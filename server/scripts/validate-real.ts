/**
 * Real-data validation — what the public datasets in `prisma/data/` can and
 * cannot tell us about this pipeline.
 *
 * The evaluation in `evaluate.ts` runs on a simulated cohort, for the reason
 * given in `src/domain/fmd.ts`: no public dataset of FMD-labelled cattle
 * *vitals* exists. This script does the next best thing — it audits the real
 * data we do have, runs the pipeline's point-wise components on it, and states
 * plainly which parts of the framework remain untested.
 *
 * It is deliberately not called "validation of SCHMF". It is an audit plus a
 * partial external test, and it reports the limits as loudly as the results.
 *
 * Usage:  npm run validate:real
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { trainIsolationForest, isolationScore } from '../src/modules/ai/iforest.js'
import { classifyReading } from '../src/modules/ai/model.js'
import { makeRng } from '../src/modules/ai/lstm.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA = join(__dirname, '..', 'prisma', 'data')

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

type Baseline = { temp: number; heart: number; resp: number; rumination: number }

function loadBaseline(): Baseline[] {
  const lines = readFileSync(join(DATA, 'cattle_health_baseline.csv'), 'utf8').trim().split('\n')
  lines.shift()
  const out: Baseline[] = []
  for (const l of lines) {
    const [temp, heart, resp, rumination] = l.split(',').map(Number)
    if ([temp, heart, resp, rumination].every(Number.isFinite)) out.push({ temp, heart, resp, rumination })
  }
  return out
}

type DiseasedCow = { temp: number; heart: number; disease: string; lameness: boolean; lesions: boolean; appetiteLoss: boolean }

function loadDiseasedCows(): DiseasedCow[] {
  const raw = readFileSync(join(DATA, 'animal_disease_prediction.csv'), 'utf8').trim().split('\n')
  const cols = raw.shift()!.split(',')
  const idx = (n: string) => cols.indexOf(n)
  const out: DiseasedCow[] = []
  for (const line of raw) {
    const c = line.split(',')
    if (c[idx('Animal_Type')]?.trim() !== 'Cow') continue
    const temp = parseFloat((c[idx('Body_Temperature')] ?? '').replace('°C', ''))
    const heart = Number(c[idx('Heart_Rate')])
    if (!Number.isFinite(temp) || !Number.isFinite(heart)) continue
    out.push({
      temp,
      heart,
      disease: c[idx('Disease_Prediction')]?.trim() ?? '',
      lameness: c[idx('Lameness')]?.trim() === 'Yes',
      lesions: c[idx('Skin_Lesions')]?.trim() === 'Yes',
      appetiteLoss: c[idx('Appetite_Loss')]?.trim() === 'Yes',
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
const sd = (a: number[]) => {
  const m = mean(a)
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length)
}
function corr(a: number[], b: number[]) {
  const ma = mean(a)
  const mb = mean(b)
  let num = 0, da = 0, db = 0
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb)
    da += (a[i] - ma) ** 2
    db += (b[i] - mb) ** 2
  }
  return da && db ? num / Math.sqrt(da * db) : 0
}
/** Exact Mann–Whitney AUC: P(score of a positive > score of a negative). */
function auc(pos: number[], neg: number[]) {
  let wins = 0
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0
  return wins / (pos.length * neg.length)
}

function head(title: string) {
  console.log(`\n${'═'.repeat(4)} ${title} ${'═'.repeat(Math.max(0, 66 - title.length))}\n`)
}

// ---------------------------------------------------------------------------
// Part A — provenance audit
// ---------------------------------------------------------------------------

function audit(baseline: Baseline[]) {
  head('A · Provenance audit — is the "real" baseline data real?')

  const names = ['temp', 'heart', 'resp', 'rumination'] as const
  const cols = names.map((n) => baseline.map((b) => b[n]))

  console.log(`  ${baseline.length.toLocaleString()} rows from cattle_health_baseline.csv\n`)
  console.log(`  ${'channel'.padEnd(12)}${'mean'.padStart(9)}${'sd'.padStart(8)}${'min'.padStart(8)}${'max'.padStart(8)}${'distinct'.padStart(10)}${'grid'.padStart(7)}`)
  names.forEach((n, i) => {
    const c = cols[i]
    const u = [...new Set(c)].sort((a, b) => a - b)
    const step = u.length > 1 ? Math.min(...u.slice(1).map((v, k) => +(v - u[k]).toFixed(4))) : 0
    console.log(
      `  ${n.padEnd(12)}${mean(c).toFixed(2).padStart(9)}${sd(c).toFixed(2).padStart(8)}${Math.min(...c).toFixed(2).padStart(8)}${Math.max(...c).toFixed(2).padStart(8)}${String(u.length).padStart(10)}${String(step).padStart(7)}`,
    )
  })

  console.log('\n  Pairwise correlation between channels:')
  let maxAbs = 0
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const r = corr(cols[i], cols[j])
      maxAbs = Math.max(maxAbs, Math.abs(r))
      console.log(`    ${names[i].padEnd(11)} ${names[j].padEnd(11)} r = ${r >= 0 ? '+' : ''}${r.toFixed(3)}`)
    }
  }

  // With n = 15,000 the sampling noise on r is about 1/sqrt(n) = 0.008, so
  // anything under ~0.03 is indistinguishable from exactly zero.
  const noise = 1 / Math.sqrt(baseline.length)
  console.log(`\n  Largest |r| = ${maxAbs.toFixed(3)}; sampling noise at n=${baseline.length} is ~${noise.toFixed(3)}.`)

  const febrile = cols[0].filter((t) => t >= 39.4).length
  console.log(`  Rows at or above the 39.4 °C pyrexia threshold: ${febrile} (${((febrile / baseline.length) * 100).toFixed(1)}%)`)

  console.log('\n  VERDICT')
  if (maxAbs < 0.05) {
    console.log('  ─ The four channels are mutually INDEPENDENT to within sampling noise.')
    console.log('    Real cattle physiology is coupled: fever drives tachycardia and')
    console.log('    tachypnoea, and this file contains thousands of rows above the pyrexia')
    console.log('    threshold. If those were real febrile animals, temp and heart rate')
    console.log('    would correlate strongly. They do not correlate at all.')
    console.log('  ─ Values sit on a clean grid with round bounds.')
    console.log('  ─ Conclusion: the MARGINAL distributions may well be drawn from real')
    console.log('    summary statistics, but the ROWS are not real joint observations.')
    console.log('    Each channel was sampled independently.')
    console.log('\n  This matters: a "healthy baseline" that contains uncoupled febrile')
    console.log('  readings cannot support a claim of clinical validation, and it is not')
    console.log('  a sound source of realistic inter-animal covariance.')
  } else {
    console.log('  ─ Channels show physiological coupling consistent with real observations.')
  }
}

// ---------------------------------------------------------------------------
// Part B — what the real data CAN test
// ---------------------------------------------------------------------------

function externalTest(baseline: Baseline[], cows: DiseasedCow[]) {
  head('B · External test — real healthy rows vs real diseased cows')

  const byDisease = new Map<string, DiseasedCow[]>()
  for (const c of cows) {
    const key = /foot and mouth/i.test(c.disease) ? 'Foot and Mouth Disease' : c.disease
    byDisease.set(key, [...(byDisease.get(key) ?? []), c])
  }
  const fmd = byDisease.get('Foot and Mouth Disease') ?? []

  console.log(`  ${cows.length} diseased cow rows across ${byDisease.size} labels.`)
  console.log(`  Foot-and-Mouth rows: ${fmd.length}`)
  if (fmd.length) {
    console.log(`    temp ${fmd.map((f) => f.temp.toFixed(1)).join(', ')} °C · heart ${fmd.map((f) => f.heart).join(', ')} bpm`)
    console.log(`    lameness: ${fmd.map((f) => (f.lameness ? 'yes' : 'no')).join(', ')} · skin lesions: ${fmd.map((f) => (f.lesions ? 'yes' : 'no')).join(', ')}`)
    const distinct = new Set(fmd.map((f) => `${f.temp}|${f.heart}`)).size
    if (distinct < fmd.length) {
      console.log(`    ⚠ only ${distinct} DISTINCT vital vector(s) among ${fmd.length} rows — effectively a single data point.`)
    }
    if (fmd.every((f) => !f.lameness && !f.lesions)) {
      console.log('    ⚠ none of the FMD rows record lameness or skin lesions, the two')
      console.log('      cardinal clinical signs of FMD. The labels are questionable.')
    }
  }

  // Only temp and heart appear in BOTH files, so that is the whole usable
  // feature space for a real-vs-real comparison.
  console.log('\n  Shared channels between the two files: temp, heart. That is the entire')
  console.log('  usable feature space here — the disease file has no respiration,')
  console.log('  rumination, behavioural or environmental columns.\n')

  const rng = makeRng(20260820)
  const shuffled = [...baseline]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.uniform() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const split = Math.floor(shuffled.length * 0.8)
  const trainRows = shuffled.slice(0, split)
  const testHealthy = shuffled.slice(split)

  // Standardise on the TRAINING half only.
  const mu = [mean(trainRows.map((r) => r.temp)), mean(trainRows.map((r) => r.heart))]
  const sg = [sd(trainRows.map((r) => r.temp)), sd(trainRows.map((r) => r.heart))]
  const z = (t: number, h: number) => [(t - mu[0]) / sg[0], (h - mu[1]) / sg[1]]

  const forest = trainIsolationForest(trainRows.map((r) => z(r.temp, r.heart)), {
    trees: 128,
    subsampleSize: 256,
    seed: 99,
  })

  const healthyScores = testHealthy.map((r) => isolationScore(forest, z(r.temp, r.heart)))
  const diseasedScores = cows.map((c) => isolationScore(forest, z(c.temp, c.heart)))

  console.log('  Isolation Forest trained on 80% of the healthy rows (temp, heart only),')
  console.log('  scored on the held-out 20% and on every real diseased cow:\n')
  console.log(`    healthy  (n=${testHealthy.length.toLocaleString()})  mean anomaly ${mean(healthyScores).toFixed(4)}`)
  console.log(`    diseased (n=${cows.length})      mean anomaly ${mean(diseasedScores).toFixed(4)}`)
  console.log(`    ROC-AUC (diseased vs healthy) = ${auc(diseasedScores, healthyScores).toFixed(4)}`)

  // The supervised classifier needs resp + rumination, which the disease file
  // lacks. Substituting the healthy median would make the comparison measure
  // the substitution, so it is only run on the two channels it can honestly see.
  const clsHealthy = testHealthy.map((r) => classifyReading(r).probability)
  console.log(`\n  Supervised classifier on the held-out real healthy rows:`)
  console.log(`    mean P(at risk) = ${mean(clsHealthy).toFixed(4)}  ` +
    `(flagged at-risk: ${((clsHealthy.filter((p) => p >= 0.5).length / clsHealthy.length) * 100).toFixed(1)}%)`)
  console.log('    It is NOT run on the diseased rows: that file has no respiration or')
  console.log('    rumination column, and filling them with healthy medians would measure')
  console.log('    the filling, not the animal.')

  if (fmd.length >= 1) {
    const fmdScores = fmd.map((c) => isolationScore(forest, z(c.temp, c.heart)))
    console.log(`\n  The ${fmd.length} FMD rows score ${fmdScores.map((s) => s.toFixed(3)).join(', ')} ` +
      `against a healthy mean of ${mean(healthyScores).toFixed(3)}.`)
    console.log('  With one distinct data point this is an anecdote, not a measurement.')
  }
}

// ---------------------------------------------------------------------------
// Part C — what cannot be tested
// ---------------------------------------------------------------------------

function limits() {
  head('C · What real data CANNOT test here')
  const rows: Array<[string, string]> = [
    ['LSTM autoencoder', 'Both files are cross-sectional: one row per animal, no timestamps. The sequence model needs 29 consecutive epochs per animal. Stitching unrelated rows into a fake timeline would manufacture the temporal structure the model is meant to discover.'],
    ['Detection delay / lead time', 'Requires longitudinal records with a known clinical-onset date. Neither file has a time axis at all.'],
    ['THI compensation', 'No ambient temperature or humidity columns anywhere in the real data.'],
    ['Behavioural channels', 'No activity, feeding, step-count or GPS columns. Five of the eight engineered features cannot be computed.'],
    ['FMD specificity', 'Two labelled rows, identical to each other, neither recording lameness or lesions.'],
    ['False-alarm rate', 'Needs healthy animals observed over time. There is no time axis.'],
  ]
  for (const [what, why] of rows) {
    console.log(`  ${what}`)
    console.log(`    ${why}\n`)
  }
  console.log('  What WOULD close this gap: a longitudinal collar dataset — per-animal')
  console.log('  time series of temperature, heart rate, rumination and activity, with')
  console.log('  veterinary-confirmed FMD diagnosis dates. Sources worth pursuing are')
  console.log('  national FMD surveillance programmes and commercial collar vendors')
  console.log('  (Allflex/SCR, Nedap, Afimilk), whose rumination data underpins the')
  console.log('  Džermeikaitė et al. figures this framework is parameterised from.')
}

function main() {
  const baseline = loadBaseline()
  const cows = loadDiseasedCows()
  console.log('SCHMF — real-data audit and partial external test')
  audit(baseline)
  externalTest(baseline, cows)
  limits()
  head('Summary')
  console.log('  The public data in this repository can support an audit and a narrow')
  console.log('  two-channel separability test. It cannot support a claim that this')
  console.log('  framework detects FMD preclinically. The §IV figures remain simulation')
  console.log('  results, and should be quoted as such.\n')
}

main()
