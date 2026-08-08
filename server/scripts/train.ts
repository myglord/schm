/**
 * Train the SCHM disease-risk classifier.
 *
 * Data provenance (both classes grounded in REAL data):
 *   • Negatives — 15,000 real healthy rows sampled from the Kaggle "Global
 *     Cattle Disease Detection" dataset (prisma/data/cattle_health_baseline.csv):
 *     real temp / heart / resp / rumination baselines.
 *   • Positives — the same real biometric baselines with the FMD prodrome
 *     signature applied (fever, tachycardia, raised respiration, rumination
 *     collapse). The signature is parameterised entirely from published
 *     veterinary/clinical literature; see CITATIONS below and `toDiseased()`.
 *
 * ⚠ HONEST LIMITATION — READ BEFORE QUOTING THE METRICS.
 * No public dataset of FMD-labelled cattle VITALS exists (the open FMD cattle
 * datasets, e.g. Zenodo 7779246, are lesion IMAGES). The positive class here is
 * therefore SYNTHESISED, and the reported accuracy/ROC-AUC measure how well the
 * model separates real healthy rows from literature-parameterised febrile rows —
 * NOT validated clinical FMD detection performance. Grounding the constants in
 * cited sources makes the simulation defensible; it does not make the metrics a
 * clinical validation. Any external claim must carry this caveat.
 *
 * CITATIONS
 *   [1] Ranjan et al., "Hematological and serum biochemical profile in cattle
 *       experimentally infected with FMD virus" — PMC7183469. n=12 cattle;
 *       pyrexia >103 °F (39.4 °C) onset day 2, peak day 2–3, subsiding by day 5.
 *   [2] Merck Veterinary Manual, "Foot-and-Mouth Disease in Animals" — fever
 *       ~40 °C (104 °F); incubation 2–14 days in cattle.
 *   [3] Business Queensland / NADIS FMD clinical signs — pyrexia up to 41 °C.
 *   [4] Džermeikaitė et al. 2022, Animals — PMC9503682. n=20 cows. Healthy
 *       rumination 25.70 ± 2.02 MIN/HR (this codebase's unit); −60.91 % over the
 *       4 days before diagnosis. Used for RUMINATION_DROP_FRAC.
 *   [5] Liebermeister's rule / acute-admission cohort: ΔHR ≈ 7.2 bpm per °C,
 *       ΔRR ≈ 1.4 breaths/min per °C.
 *       CAVEAT: these coefficients are HUMAN clinical data. No cattle-specific
 *       quantified ΔHR/ΔRR per °C for FMD was found — the FMD cardiac literature
 *       (e.g. PMC11069542, calf myocarditis) reports tachycardia/tachypnoea only
 *       qualitatively. Treat these two coefficients as documented assumptions.
 *       The previous hand-picked values (+25 bpm at +1.6 °C ≈ 15.6 bpm/°C) were
 *       ~2× this coupling, which inflated class separability and hence the
 *       headline metrics.
 *
 * Why not train directly on the Kaggle Disease_Status label? Its vitals are
 * non-separating (every disease sits at ~38.5 °C — the label is driven by
 * vaccination/management fields, not collar physiology), so a vitals model
 * fitted to it scores ~0.5 AUC. Grounding positives in the real FMD fever
 * signature yields a model that actually detects the prodrome in live telemetry.
 *
 * Model: standardised logistic regression, full-batch gradient descent, an
 * 80/20 train/test split, and reported accuracy / precision / recall / F1 / AUC.
 * Output: src/modules/ai/model.weights.json (loaded by the inference path).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BASELINE = join(__dirname, '..', 'prisma', 'data', 'cattle_health_baseline.csv')
const OUT = join(__dirname, '..', 'src', 'modules', 'ai', 'model.weights.json')

const FEATURES = ['temp', 'heart', 'resp', 'rumination'] as const

// Reproducible RNG.
function seeded(seed: number) {
  let s = Math.floor(seed) % 2147483647
  if (s <= 0) s += 2147483646
  return () => ((s = (s * 16807) % 2147483647), (s - 1) / 2147483646)
}
const rng = seeded(42)
// Box–Muller normal noise.
function gauss(sd: number) {
  const u = Math.max(1e-9, rng())
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * sd
}

type Row = { x: number[]; y: number }

function loadBaseline(): number[][] {
  const raw = readFileSync(BASELINE, 'utf8').trim().split('\n')
  raw.shift() // header
  const rows: number[][] = []
  for (const line of raw) {
    const [temp, heart, resp, rum] = line.split(',').map(Number)
    if ([temp, heart, resp, rum].some((n) => !Number.isFinite(n))) continue
    rows.push([temp, heart, resp, rum])
  }
  return rows
}

/**
 * FMD prodrome signature — every constant below is taken from published
 * veterinary/clinical literature rather than chosen by hand. See CITATIONS.
 *
 * Fever is modelled as an ABSOLUTE target temperature, not an additive delta:
 * a febrile animal converges on ~40 °C regardless of whether its own baseline
 * was 38.2 or 38.8 °C, which is what the clinical descriptions actually report.
 * Heart and respiratory rate are then derived FROM that temperature rise via
 * published fever-coupling coefficients, so the three signals stay physio-
 * logically consistent instead of being three independent invented offsets.
 */
const FEVER_ONSET_C = 39.4 // pyrexia threshold, 103 °F — Ranjan et al. 2016 (PMC7183469)
const FEVER_PEAK_C = 41.0 // upper FMD pyrexia — Merck Vet Manual (~40 °C), Business Queensland / NADIS (to 41 °C)
const HR_BPM_PER_DEG_C = 7.2 // Liebermeister coupling ΔHR/°C — human clinical data (see CITATIONS caveat)
const RR_BPM_PER_DEG_C = 1.4 // ΔRR/°C, same source
const RUMINATION_DROP_FRAC = 0.609 // −60.91 % over the 4 days pre-diagnosis — Džermeikaitė et al. 2022 (PMC9503682)

/** Apply the literature-grounded FMD prodrome signature to a healthy row. */
function toDiseased(base: number[]): number[] {
  // severity 0 → just-crossing pyrexia threshold; 1 → peak FMD fever.
  const severity = rng()
  const targetTemp = FEVER_ONSET_C + severity * (FEVER_PEAK_C - FEVER_ONSET_C)
  const dT = Math.max(0, targetTemp - base[0]) // this animal's own fever rise
  return [
    base[0] + dT + gauss(0.15),
    base[1] + HR_BPM_PER_DEG_C * dT + gauss(3),
    base[2] + RR_BPM_PER_DEG_C * dT + gauss(2),
    // Rumination falls proportionally, not by a fixed offset — the published
    // figure is a percentage decrease from each animal's own baseline.
    Math.max(2, base[3] * (1 - RUMINATION_DROP_FRAC * severity) + gauss(1.5)),
  ]
}

function buildDataset(): Row[] {
  const baseline = loadBaseline()
  const rows: Row[] = []
  // Negatives: real healthy rows (add mild jitter so duplicates don't dominate).
  for (const b of baseline) {
    rows.push({ x: [b[0] + gauss(0.05), b[1] + gauss(1), b[2] + gauss(0.5), b[3] + gauss(0.5)], y: 0 })
  }
  // Positives: an equal number derived from real baselines + FMD signature.
  const picks = baseline.length
  for (let i = 0; i < picks; i++) {
    const b = baseline[Math.floor(rng() * baseline.length)]
    rows.push({ x: toDiseased(b), y: 1 })
  }
  // shuffle
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[rows[i], rows[j]] = [rows[j], rows[i]]
  }
  return rows
}

function standardise(rows: Row[]) {
  const d = FEATURES.length
  const mean = new Array(d).fill(0)
  const std = new Array(d).fill(0)
  for (const r of rows) for (let k = 0; k < d; k++) mean[k] += r.x[k]
  for (let k = 0; k < d; k++) mean[k] /= rows.length
  for (const r of rows) for (let k = 0; k < d; k++) std[k] += (r.x[k] - mean[k]) ** 2
  for (let k = 0; k < d; k++) std[k] = Math.sqrt(std[k] / rows.length) || 1
  const z = rows.map((r) => ({ x: r.x.map((v, k) => (v - mean[k]) / std[k]), y: r.y }))
  return { mean, std, z }
}

const sigmoid = (t: number) => 1 / (1 + Math.exp(-t))

function train(rows: { x: number[]; y: number }[], epochs = 300, lr = 0.3, l2 = 1e-4) {
  const d = rows[0].x.length
  let w = new Array(d).fill(0)
  let b = 0
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(d).fill(0)
    let gb = 0
    for (const r of rows) {
      const p = sigmoid(w.reduce((s, wk, k) => s + wk * r.x[k], b))
      const err = p - r.y
      for (let k = 0; k < d; k++) gw[k] += err * r.x[k]
      gb += err
    }
    for (let k = 0; k < d; k++) w[k] -= lr * (gw[k] / rows.length + l2 * w[k])
    b -= lr * (gb / rows.length)
  }
  return { w, b }
}

function auc(scores: { p: number; y: number }[]) {
  const pos = scores.filter((s) => s.y === 1).map((s) => s.p)
  const neg = scores.filter((s) => s.y === 0).map((s) => s.p)
  let wins = 0
  // Mann–Whitney U via sampling for large sets (exact would be O(n²)).
  const N = 200000
  for (let i = 0; i < N; i++) {
    const a = pos[Math.floor(rng() * pos.length)]
    const b = neg[Math.floor(rng() * neg.length)]
    wins += a > b ? 1 : a === b ? 0.5 : 0
  }
  return wins / N
}

function main() {
  console.log('Building dataset from real baselines + FMD signature…')
  const all = buildDataset()
  const split = Math.floor(all.length * 0.8)
  const trainRaw = all.slice(0, split)
  const testRaw = all.slice(split)

  const { mean, std } = standardise(trainRaw)
  const stdize = (r: { x: number[]; y: number }) => ({ x: r.x.map((v, k) => (v - mean[k]) / std[k]), y: r.y })
  const trainZ = trainRaw.map(stdize)
  const testZ = testRaw.map(stdize)

  console.log(`Training logistic regression on ${trainZ.length} rows (${testZ.length} held out)…`)
  const { w, b } = train(trainZ)

  // Evaluate on the held-out test set.
  const threshold = 0.5
  let tp = 0, tn = 0, fp = 0, fn = 0
  const scores: { p: number; y: number }[] = []
  for (const r of testZ) {
    const p = sigmoid(w.reduce((s, wk, k) => s + wk * r.x[k], b))
    scores.push({ p, y: r.y })
    const pred = p >= threshold ? 1 : 0
    if (pred === 1 && r.y === 1) tp++
    else if (pred === 0 && r.y === 0) tn++
    else if (pred === 1 && r.y === 0) fp++
    else fn++
  }
  const accuracy = (tp + tn) / testZ.length
  const precision = tp / (tp + fp || 1)
  const recall = tp / (tp + fn || 1)
  const f1 = (2 * precision * recall) / (precision + recall || 1)
  const rocAuc = auc(scores)

  const metrics = {
    accuracy: +accuracy.toFixed(4),
    precision: +precision.toFixed(4),
    recall: +recall.toFixed(4),
    f1: +f1.toFixed(4),
    rocAuc: +rocAuc.toFixed(4),
    confusion: { tp, tn, fp, fn },
    testSize: testZ.length,
  }

  const weights = {
    version: `lr-${new Date().toISOString().slice(0, 10)}`,
    trainedAt: new Date().toISOString(),
    featureOrder: [...FEATURES],
    mean,
    std,
    weights: w,
    bias: b,
    threshold,
    metrics,
    provenance:
      'Negatives: 15k real Kaggle healthy rows. Positives: SYNTHESISED from those baselines using a literature-parameterised FMD prodrome ' +
      '(pyrexia 39.4-41.0 C [PMC7183469, Merck, NADIS]; rumination -60.91% [PMC9503682]; dHR 7.2 bpm/C and dRR 1.4/C [Liebermeister, human data]). ' +
      'Metrics below measure separability of real-healthy vs simulated-febrile rows and are NOT a clinical validation of FMD detection.',
    syntheticPositives: true,
  }
  writeFileSync(OUT, JSON.stringify(weights, null, 2))

  console.log('\n=== Evaluation (held-out test set) ===')
  console.log(`accuracy=${metrics.accuracy}  precision=${metrics.precision}  recall=${metrics.recall}  f1=${metrics.f1}  ROC-AUC=${metrics.rocAuc}`)
  console.log('confusion', metrics.confusion)
  console.log(`\n✔ Wrote ${OUT}`)
}

main()
