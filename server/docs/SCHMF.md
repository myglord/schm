# SCHMF — implementation notes

Maps *"Smart Cattle Health Monitoring: A Multi-Sensor Intelligence Framework For
Preclinical Foot-And-Mouth Disease Surveillance"* onto this codebase, section by
section, and records what the implementation actually measured.

---

## Where each section lives

| Paper | Component | Code |
|---|---|---|
| §III-A Data Acquisition | 13-channel sensor model, FMD prodrome physiology | [`src/domain/telemetry.ts`](../src/domain/telemetry.ts) |
| §III-B Communication | Gateways, BLE/LoRaWAN link state, store-and-forward, duty cycle | [`src/modules/gateways/`](../src/modules/gateways), [`scripts/device-simulator.ts`](../scripts/device-simulator.ts) |
| §III-C Preprocessing | Kalman imputation → THI compensation → IQR gate → EWMA | [`src/domain/preprocess.ts`](../src/domain/preprocess.ts) |
| §III-C Feature engineering | The paper's eight indicators | [`src/domain/features.ts`](../src/domain/features.ts) |
| §III-C Intelligence | LSTM autoencoder, Isolation Forest, fusion | [`src/modules/ai/lstm.ts`](../src/modules/ai/lstm.ts), [`iforest.ts`](../src/modules/ai/iforest.ts), [`schmf.ts`](../src/modules/ai/schmf.ts) |
| §III-D Decision Support | Four-band ladder, escalation, multi-channel alerts | [`src/modules/alerts/notify.ts`](../src/modules/alerts/notify.ts) |
| §IV Results | Evaluation harness | [`scripts/evaluate.ts`](../scripts/evaluate.ts) |

Every sample — real collar, fleet simulator or built-in simulator — flows
through one function, [`ingestReading`](../src/modules/ingest/ingest.service.ts),
which runs all five layers in order.

---

## Layer 1 · Data Acquisition

Thirteen channels, matching §III-A:

- **physiological** — body temperature, heart rate, heart-rate variability (SDNN), respiration rate, rumen activity
- **behavioural** — activity index, feeding duration, step count, GPS movement distance, latitude/longitude
- **environmental** — ambient temperature, relative humidity, ammonia, air quality

The FMD prodrome is parameterised by a severity `s ∈ [0,1]` anchored at both
ends: `s = 0.5` is clinical onset (core temperature reaches the 39.4 °C pyrexia
threshold), `s = 1.0` is peak fever at 41 °C. Everything below 0.5 is the
preclinical window this system exists to detect. Heart and respiratory rate are
*derived* from the temperature rise through published fever-coupling
coefficients rather than invented independently, so the three signals stay
physiologically consistent.

Cited constants — see the header of `telemetry.ts` for full references:

| Constant | Value | Source |
|---|---|---|
| Pyrexia onset | 39.4 °C | Ranjan et al. 2016, PMC7183469 |
| Peak FMD fever | 41.0 °C | NADIS / Business Queensland |
| Rumination collapse | −60.91 % | Džermeikaitė et al. 2022, PMC9503682 |
| Healthy rumination | 25.70 ± 2.02 min/hr | Džermeikaitė et al. 2022 |
| ΔHR per °C | 7.2 bpm | Liebermeister — **human data, documented assumption** |
| ΔRR per °C | 1.4 /min | as above — **documented assumption** |
| THI | NRC 1971 | standard dairy heat-stress index |

Feeding is modelled as discrete circadian bouts (~9.2/day, peaking at dawn and
dusk) rather than a constant rate — without that, "feeding frequency" saturates
and stops being a usable feature.

---

## Layer 2 · Communication

`Gateway` is a first-class model. Devices carry link state: BLE or LoRaWAN,
RSSI, SNR, spreading factor, store-and-forward queue depth, cumulative airtime,
and an edge-processing flag.

Three behaviours are implemented rather than described:

- **Edge processing** — collars run their own IQR gate and EWMA before
  transmitting. A channel the collar knows is bad is *omitted*, not zero-filled:
  the server's Kalman filter reconstructs a gap far better than it recovers from
  a confidently wrong number.
- **Store-and-forward** — when a gateway drops, collars behind it buffer to
  on-device flash and replay the backlog **in timestamp order** once the link
  returns. Ordering matters because the Kalman filter, the EWMA and the LSTM are
  all stateful and causal; a shuffled backlog corrupts every score derived from it.
- **Duty cycle** — a 1 % allowance at SF10 (698 ms/frame) permits ~51 frames per
  simulated hour. The live reading always takes the first frame; the backlog
  drains with what is left, so a long outage takes several hours to clear.

Verified end to end against a live API: 192 readings buffered through repeated
gateway outages and replayed with zero loss.

---

## Layer 3 · Preprocessing

Runs in the order §III-C specifies, per animal, strictly causally — no step ever
looks ahead, because the same code runs online in ingestion and offline in the
evaluation, and a peek would make the reported detection delays fiction.

1. **Kalman imputation** — a constant-velocity filter per channel. A missing
   channel takes a predict-only step; that prediction *is* the imputation.
   Measurement noise `R` is derived from the published dispersions the
   acquisition model reproduces, not guessed.
2. **THI compensation** — subtracts the environmental heat load using the *same*
   slope constants the acquisition model uses to add it, so compensation is the
   exact algebraic inverse rather than an independently tuned correction.
3. **IQR gate** — Tukey fence at k = 3 ("far out"), not the usual 1.5. At 1.5 a
   genuine fever ramp trips the gate and gets erased.
4. **EWMA** — α = 0.35.

A rejected outlier is not dropped; it is treated as missing and handed back to
the Kalman predictor, so a bad sample still advances the state estimate.

> **Bug worth recording.** The first implementation used an ad-hoc diagonal `Q`
> that put *more* noise on the level than the rate. That makes the velocity
> estimate stiff: the filter learned a positive slope during a fever ramp and
> could not unlearn it at the plateau, extrapolating to 44 °C and beyond. The
> failure is silent — it produces confident, impossible readings, and it was
> inflating apparent early-warning lead times because the filter ran *ahead* of
> the data. Fixed by using the proper constant-velocity form
> `Q = q·[[dt⁴/4, dt³/2], [dt³/2, dt²]]` and saturating the level to each
> channel's physical range.

### The eight features (§III-C)

`tempMean` · `hrv` · `respFluct` · `activityIndex` · `feedingFreq` ·
`ruminationDur` · `movementDist` · `envStress`

Computed over a rolling 6-epoch window. `respFluct` is measured on the
environment-corrected but *pre-EWMA* series — smoothing removes exactly the
variability that feature is trying to capture.

---

## Layer 4 · Intelligence

**LSTM autoencoder** — encoder LSTM compresses 24 feature vectors into a
16-dimensional latent, decoder expands it back, linear head projects to feature
space. Forward pass, backpropagation through time and Adam are all written out
in [`lstm.ts`](../src/modules/ai/lstm.ts); nothing is a stand-in. The BPTT
gradients were verified against central finite differences across all six
parameter tensors (worst relative error 1.4 × 10⁻⁵).

**Isolation Forest** — Liu, Ting & Zhou (ICDM 2008), implemented exactly:
subsampling without replacement, height limit ⌈log₂ ψ⌉, harmonic-number path
correction, `s(x,n) = 2^(−E[h(x)]/c(n))`. 128 trees, ψ = 256.

**Both are trained on healthy animals only.** The models never see a case of
FMD, so they cannot be accused of memorising the synthetic disease signature.
Disease appears for the first time at test time.

**Calibration** — the two raw scores live on incomparable scales (a mean squared
error vs. a path-length ratio), so adding them directly would be meaningless.
Both are mapped through the healthy population's own distribution:

```
z = (raw − q50) / (q99 − q50)
S = 1 − 2^(−max(0, z))
```

0 at the healthy median, exactly 0.5 at the 99th percentile of healthy animals.
After this both scores mean the same thing and the paper's weighted sum is well
defined.

**Fusion** — `S = α·S_lstm + β·S_iforest`. The paper leaves α and β
unspecified, so they are **fitted**, not asserted: `npm run calibrate` sweeps α
and picks by F1 on a cohort disjoint from the evaluation set. Many weightings
tie at the top, so among ties the most *balanced* is taken — the fusion should
lean on both models. Current value: **α = β = 0.5**.

**Temporal integration** — the banded score is an EWMA (α = 0.12, ≈8 epochs of
memory) of the fused score. A healthy animal occasionally throws a high
instantaneous score; a disease holds it high epoch after epoch. This is what
makes the false-alarm rate liveable.

---

## Layer 5 · Decision Support

Four bands, **thresholds fitted to data** rather than chosen round. Each band
prescribes a different action, so each sits at a different point on the curve:

| Band | Range | Action | How the threshold was chosen |
|---|---|---|---|
| Normal | 0–33 | none | — |
| Moderate | 34–50 | watch; re-check at next milking | lowest threshold with per-animal false alarms ≤ 35 % |
| High | 51–68 | vet exam within 12 h | threshold maximising F1 |
| Critical | 69–100 | isolate now, call the vet | median score an infected animal reaches **at clinical onset** |

Anchoring Critical to ground truth rather than to a precision floor matters:
above High the precision is often already perfect, so any precision rule puts
Critical a point or two above High and the two bands stop meaning different
things.

Calibration runs on its own cohort seed, disjoint from the evaluation cohort, so
§IV is not reporting the numbers the operating point was fitted to.

Alerts fire on **escalation**, not on state — an animal sitting in High for two
days is one alert, not two thousand. Notification channels escalate with the
band: dashboard → mobile → SMS. The dashboard driver is real (WebSocket push);
mobile and SMS are typed seams that log rather than pretend.

---

## Real data — what it can and cannot support

`npm run validate:real` audits the two public datasets in `prisma/data/` and
runs the pipeline's point-wise components on them.

### The "real healthy baseline" is not what it claims

`cattle_health_baseline.csv` (15,000 rows) is described upstream as real
biometric baselines. The audit says otherwise:

| Check | Result |
|---|---|
| Pairwise correlation, all 6 channel pairs | largest \|r\| = **0.027** (sampling noise at n=15,000 is 0.008) |
| Rows at or above the 39.4 °C pyrexia threshold | 2,093 (**14 %**) |
| Value grid | temp 0.1, heart 1, resp 1, rumination 0.2, round bounds |

Real physiology is coupled — a febrile animal is tachycardic. A file containing
2,000 febrile readings in which temperature and heart rate are **completely
uncorrelated** cannot be a set of real joint observations. The marginal
distributions are plausibly derived from real summary statistics; the rows were
assembled by sampling each channel independently.

This is used, carefully. Each simulated animal's healthy set-point is drawn from
a real row (filtered to a plausible resting envelope, 8,730 of 15,000 rows
survive), which imports **realistic per-channel dispersion** — 3–4× wider
between-animal variation than the ranges originally hard-coded:

| Inter-animal SD | Invented ranges | Real rows |
|---|---|---|
| temp | 0.12 °C | **0.45 °C** |
| heart | 2.9 bpm | **11.3 bpm** |
| resp | 1.5 /min | **5.5 /min** |
| rumination | 1.2 min/hr | **4.6 min/hr** |

It does **not** import realistic covariance, because there is none to import.
The physiological coupling in the simulation still comes from the cited fever
model. That distinction is enforced in code and documented at
`loadHealthyBaselines` in `src/domain/fmd.ts`.

Adopting the real dispersion made the problem materially harder and changed the
headline finding — see the ablations below.

### The FMD labels are unusable

`animal_disease_prediction.csv` has 431 rows, of which **68 are cattle** and
**2 are labelled Foot-and-Mouth**. Those two rows are identical to each other
(40.1 °C, 90 bpm — effectively one data point), and neither records lameness or
skin lesions, the two cardinal clinical signs of FMD. The file also has no
respiration, rumination, behavioural or environmental columns.

### What the real data does support

The only channels present in both files are temperature and heart rate. On that
two-dimensional space, an Isolation Forest trained on 80 % of the healthy rows
and scored on the held-out 20 % plus all 68 real diseased cattle:

| | |
|---|---|
| Mean anomaly, healthy (n = 3,000) | 0.472 |
| Mean anomaly, diseased (n = 68) | 0.524 |
| **ROC-AUC, diseased vs healthy** | **0.787** |

That is a genuine external signal — trained only on healthy animals, the forest
ranks a real diseased cow as more anomalous than a real healthy one 79 % of the
time, using two channels. It is not FMD detection, and it is not preclinical.

### What real data cannot test here

Both files are **cross-sectional**: one row per animal, no timestamps. That
rules out, entirely:

- **the LSTM autoencoder** — it needs 29 consecutive epochs per animal;
  stitching unrelated rows into a fake timeline would manufacture the very
  temporal structure the model exists to discover
- **detection delay** — needs a time axis and a clinical-onset date
- **false-alarm rate** — needs healthy animals observed over time
- **THI compensation** — no ambient temperature or humidity columns
- **five of the eight engineered features** — no behavioural columns

Closing this gap needs a longitudinal collar dataset: per-animal time series of
temperature, heart rate, rumination and activity with veterinary-confirmed FMD
diagnosis dates. The realistic sources are national FMD surveillance programmes
and commercial collar vendors (Allflex/SCR, Nedap, Afimilk) — whose rumination
data underpins the Džermeikaitė et al. figures this framework is parameterised
from in the first place.

---

## §IV Results

`npm run evaluate` — 200 unseen animals (100 infected), 336 epochs each, seed
90210, disjoint from both training and threshold calibration. Animals' healthy
baselines are drawn from the real dataset (see above).

### Headline

| Metric | Value |
|---|---|
| Accuracy | **0.985** |
| Precision | **0.980** |
| Recall | **0.990** |
| F1 | **0.985** |
| False alarms | 2.0 % of healthy animals; 0.78 alarming epochs per 100 healthy animal-days |

An infected animal counts as detected **only if the alert fires at or before
clinical onset**. A late alert is scored as a miss — a stockman would already
have seen the animal. 99 of 100 infected animals were detected preclinically.

Calibrated operating point: `S = 0.3·S_lstm + 0.7·S_iforest`, bands at
31 / 44 / 56.

### Early warning by band

| Band | Median lead | Mean lead | ≥48 h | False alarms |
|---|---|---|---|---|
| Moderate | 23 h | 43.5 h | 17 % | 35 % |
| High | 10 h | 14.8 h | 2 % | 2 % |
| Critical | 3.5 h | 4.2 h | 0 % | 0 % |

> ### ⚠ The paper's 48–72 h claim is not reproduced here
>
> The abstract claims detection "approximately 48–72 hours before the appearance
> of clinical signs". This implementation achieves a **median 23 h** at the
> earliest actionable band, with **17 % of animals** warned 48 h or more ahead
> (mean 43.5 h — the distribution is heavily right-skewed, so a minority get
> multi-day warning while the median animal gets about a day).
>
> This is reported as measured. At 48 h before clinical onset the modelled
> animal is at severity ≈0.08: roughly **+0.1 °C** core temperature, −7 %
> rumination, −5 % feeding — against a herd whose animals naturally differ by
> ±0.45 °C. Separating that is hard, and under the noise, dropout, sensor-fault
> and weather conditions simulated here it mostly is not achievable at a
> false-alarm rate anyone would run a farm on. The threshold sweep in the results
> file shows the trade explicitly.
>
> Either the paper's claim needs the caveat, or it needs a sensor suite with
> lower noise and a herd with tighter baselines than the real data suggests.
> It should not be quoted from this implementation without qualification.

### Ablations

| Variant | F1 | Median lead | False alarms |
|---|---|---|---|
| **SCHMF fused** (α=0.3, β=0.7) | **0.985** | 10 h | 2 % |
| LSTM-AE only | 0.840 | 11 h | 38 % |
| iForest only | 0.921 | 12 h | 2 % |
| Clinical index (no learning) | 0.058 | 7 h | 0 % |

Two findings worth stating plainly:

1. **Fusion earns its place — but only once the herd is realistic.** With the
   original hard-coded baselines (inter-animal SD 0.12 °C) the Isolation Forest
   *alone* slightly outperformed the fusion. Adopting the real dataset's
   dispersion (SD 0.45 °C) reversed that: the point-wise detector's recall falls
   to 0.87 because genuinely different animals start looking anomalous, and the
   fused model beats both components by a clear margin. The paper's argument for
   multi-model fusion holds up specifically under realistic between-animal
   variation — which is an argument the paper does not make, and should.
2. **A threshold rule detects almost nothing preclinically.** The deterministic
   clinical index, given the same cleaned telemetry, reaches the alert level
   before clinical signs in 3 of 100 animals (F1 0.058). This is the strongest
   support in these results for the paper's central premise that conventional
   threshold monitoring cannot do preclinical detection.

### Environmental compensation

Measured on healthy animals only, across a cohort where **71 % of epochs** sit
above the THI heat-stress threshold:

| | With compensation | Without |
|---|---|---|
| Correlation of risk with THI | **−0.151** | **+0.342** |
| Mean risk, heat-stress epochs | 13.28 | 21.05 |
| Mean risk, thermally-neutral epochs | 16.37 | 17.01 |
| Weather-induced risk inflation | −3.09 | **+4.04** |

Without compensation a healthy animal on a hot afternoon reads 4.0 risk points
sicker than the same animal at dawn. With it, the effect reverses slightly — an
artefact of the risk index's one-sided rectifiers, not over-correction. This
supports the paper's claim that inadequate environmental compensation is a major
false-alarm source.

Measured on the clinical index because it is analytic and identical in both
arms; scoring the learned detectors on uncompensated input would confound the
ablation with train/test distribution shift.

### Preprocessing load

0.18 channels imputed and 0.065 outliers rejected per epoch — the cleaning layer
had real work to do, which is the point of injecting dropout and sensor faults.

---

## ⚠ These are simulation results

No public dataset of FMD-labelled cattle **vitals** exists. The open FMD cattle
datasets are lesion photographs; the large livestock-disease tables carry
management labels whose vitals do not separate (every disease sits at ≈38.5 °C,
and a vitals classifier fitted to those labels scores ~0.5 AUC).

The disease trajectory is therefore **generated** from literature-parameterised
physiology. What is real: healthy baselines sampled from the Kaggle cattle
dataset, noise dispersions reproducing published SDs, the measured −60.91 %
rumination collapse, the cited pyrexia range, and a weather model producing
genuine heat-stress episodes.

**These figures measure how well the pipeline recovers a known, cited signature
from realistic noise, dropout, sensor faults and weather. They are not a
clinical validation of FMD detection.** Any external claim must carry that
caveat.

---

## Reproducing

```bash
cd server
npm run validate:real  # audit the public datasets + two-channel external test
npm run train          # classifier + LSTM-AE + Isolation Forest, then calibrate
npm run evaluate       # §IV — writes prisma/data/evaluation.results.json
```

`npm run train` chains three steps: `train:classifier`, `train:schmf` and
`calibrate`. Total runtime ≈2 minutes on a laptop, pure TypeScript, no Python
service and no native build step. Every stage is seeded and deterministic.

Results are served at `GET /api/v1/ai/evaluation` and rendered in the console
under **AI Lab → Evaluation**.
