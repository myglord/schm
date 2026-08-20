/**
 * LSTM Autoencoder — SCHMF Layer 4 (§III, Intelligence Layer).
 *
 * A sequence-to-sequence reconstruction model trained ONLY on healthy cattle:
 * an encoder LSTM compresses a T-step window of engineered features into a
 * single latent vector, a decoder LSTM expands that latent back into the full
 * window, and a linear head projects the decoder state to feature space. The
 * reconstruction error is the anomaly signal — the network has never been shown
 * a febrile animal, so it cannot reproduce one, and the error spikes.
 *
 * This is a genuine implementation, not a stand-in: the LSTM equations, the
 * backpropagation-through-time gradients and the Adam update are all written
 * out below and the weights are fitted by gradient descent. Nothing here is
 * hard-coded from a heuristic.
 *
 *   gates      i, f, o = σ(W·[xₜ; hₜ₋₁] + b),  g = tanh(W·[xₜ; hₜ₋₁] + b)
 *   cell       cₜ = f ⊙ cₜ₋₁ + i ⊙ g
 *   hidden     hₜ = o ⊙ tanh(cₜ)
 *   latent     z  = h_T                       (encoder final state)
 *   decoder    h'ₜ = LSTM(z, h'ₜ₋₁)           (latent repeated at every step)
 *   output     ŷₜ = W_out·h'ₜ + b_out
 *   loss       L  = mean over t,d of (ŷₜ,d − xₜ,d)²
 *
 * Pure TypeScript with flat Float64Arrays and no dependencies, so training runs
 * anywhere the API runs — no Python service, no native build step.
 */

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))
const zeros = (n: number) => new Float64Array(n)

/** Reproducible RNG + Box–Muller normal draw, so training is deterministic. */
export function makeRng(seed: number) {
  let s = Math.floor(seed) % 2147483647
  if (s <= 0) s += 2147483646
  const uniform = () => ((s = (s * 16807) % 2147483647), (s - 1) / 2147483646)
  const normal = (sd = 1) => {
    const u = Math.max(1e-12, uniform())
    const v = uniform()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * sd
  }
  return { uniform, normal }
}

// ---------------------------------------------------------------------------
// One LSTM layer
// ---------------------------------------------------------------------------

type StepCache = {
  xh: Float64Array // [xₜ ; hₜ₋₁]
  i: Float64Array
  f: Float64Array
  o: Float64Array
  g: Float64Array
  cPrev: Float64Array
  tc: Float64Array // tanh(cₜ)
}

class LstmLayer {
  readonly W: Float64Array // 4H × (D+H), row-major
  readonly b: Float64Array // 4H
  readonly gW: Float64Array
  readonly gb: Float64Array
  private mW: Float64Array
  private vW: Float64Array
  private mb: Float64Array
  private vb: Float64Array

  constructor(readonly D: number, readonly H: number, rng: ReturnType<typeof makeRng>) {
    const rows = 4 * H
    const cols = D + H
    this.W = new Float64Array(rows * cols)
    this.b = zeros(rows)
    // Xavier/Glorot init keeps the gate pre-activations in a sane range.
    const scale = Math.sqrt(1 / cols)
    for (let k = 0; k < this.W.length; k++) this.W[k] = rng.normal(scale)
    // Forget-gate bias of 1 — the standard trick that lets gradients survive
    // long sequences instead of being squashed at initialisation.
    for (let k = H; k < 2 * H; k++) this.b[k] = 1
    this.gW = new Float64Array(rows * cols)
    this.gb = zeros(rows)
    this.mW = new Float64Array(rows * cols)
    this.vW = new Float64Array(rows * cols)
    this.mb = zeros(rows)
    this.vb = zeros(rows)
  }

  zeroGrad() {
    this.gW.fill(0)
    this.gb.fill(0)
  }

  /** Run the layer over a sequence. Returns per-step hidden states + caches. */
  forward(xs: Float64Array[]): { hs: Float64Array[]; caches: StepCache[] } {
    const { D, H, W, b } = this
    const cols = D + H
    let h = zeros(H)
    let c = zeros(H)
    const hs: Float64Array[] = []
    const caches: StepCache[] = []

    for (let t = 0; t < xs.length; t++) {
      const xh = new Float64Array(cols)
      xh.set(xs[t], 0)
      xh.set(h, D)

      const i = zeros(H)
      const f = zeros(H)
      const o = zeros(H)
      const g = zeros(H)
      const cNew = zeros(H)
      const tc = zeros(H)
      const hNew = zeros(H)

      for (let k = 0; k < H; k++) {
        let zi = b[k]
        let zf = b[H + k]
        let zo = b[2 * H + k]
        let zg = b[3 * H + k]
        const ri = k * cols
        const rf = (H + k) * cols
        const ro = (2 * H + k) * cols
        const rg = (3 * H + k) * cols
        for (let j = 0; j < cols; j++) {
          const v = xh[j]
          zi += W[ri + j] * v
          zf += W[rf + j] * v
          zo += W[ro + j] * v
          zg += W[rg + j] * v
        }
        i[k] = sigmoid(zi)
        f[k] = sigmoid(zf)
        o[k] = sigmoid(zo)
        g[k] = Math.tanh(zg)
        cNew[k] = f[k] * c[k] + i[k] * g[k]
        tc[k] = Math.tanh(cNew[k])
        hNew[k] = o[k] * tc[k]
      }

      caches.push({ xh, i, f, o, g, cPrev: c, tc })
      h = hNew
      c = cNew
      hs.push(h)
    }
    return { hs, caches }
  }

  /**
   * Backpropagation through time.
   * `dhs[t]` is the gradient arriving on hₜ from outside the layer.
   * Accumulates into gW/gb and returns the gradient w.r.t. each input xₜ.
   */
  backward(dhs: Float64Array[], caches: StepCache[]): Float64Array[] {
    const { D, H, W, gW, gb } = this
    const cols = D + H
    const T = caches.length
    const dxs: Float64Array[] = new Array(T)
    let dhNext = zeros(H)
    let dcNext = zeros(H)

    for (let t = T - 1; t >= 0; t--) {
      const { xh, i, f, o, g, cPrev, tc } = caches[t]
      const dz = zeros(4 * H) // [di_raw, df_raw, do_raw, dg_raw]
      const dcCur = zeros(H)

      for (let k = 0; k < H; k++) {
        const dh = dhs[t][k] + dhNext[k]
        const dO = dh * tc[k]
        const dc = dcNext[k] + dh * o[k] * (1 - tc[k] * tc[k])
        dcCur[k] = dc * f[k] // gradient flowing to cₜ₋₁

        const dI = dc * g[k]
        const dG = dc * i[k]
        const dF = dc * cPrev[k]

        dz[k] = dI * i[k] * (1 - i[k])
        dz[H + k] = dF * f[k] * (1 - f[k])
        dz[2 * H + k] = dO * o[k] * (1 - o[k])
        dz[3 * H + k] = dG * (1 - g[k] * g[k])
      }
      dcNext = dcCur

      // dW += dz ⊗ xh ; db += dz ; dxh = Wᵀ·dz
      const dxh = zeros(cols)
      for (let r = 0; r < 4 * H; r++) {
        const d = dz[r]
        if (d === 0) continue
        const row = r * cols
        gb[r] += d
        for (let j = 0; j < cols; j++) {
          gW[row + j] += d * xh[j]
          dxh[j] += W[row + j] * d
        }
      }

      dxs[t] = dxh.slice(0, D)
      dhNext = dxh.slice(D)
    }
    return dxs
  }

  /** Adam step. `t` is the 1-based global update count (bias correction). */
  adam(lr: number, t: number, clip: number, beta1 = 0.9, beta2 = 0.999, eps = 1e-8) {
    const bc1 = 1 - Math.pow(beta1, t)
    const bc2 = 1 - Math.pow(beta2, t)
    const step = (
      p: Float64Array, gArr: Float64Array, m: Float64Array, v: Float64Array,
    ) => {
      for (let k = 0; k < p.length; k++) {
        let gk = gArr[k]
        if (gk > clip) gk = clip
        else if (gk < -clip) gk = -clip
        m[k] = beta1 * m[k] + (1 - beta1) * gk
        v[k] = beta2 * v[k] + (1 - beta2) * gk * gk
        p[k] -= (lr * (m[k] / bc1)) / (Math.sqrt(v[k] / bc2) + eps)
      }
    }
    step(this.W, this.gW, this.mW, this.vW)
    step(this.b, this.gb, this.mb, this.vb)
  }

  serialise() {
    return { D: this.D, H: this.H, W: Array.from(this.W), b: Array.from(this.b) }
  }
  load(w: number[], b: number[]) {
    this.W.set(w)
    this.b.set(b)
  }
}

// ---------------------------------------------------------------------------
// The autoencoder
// ---------------------------------------------------------------------------

export type LstmAutoencoderWeights = {
  featureDim: number
  hidden: number
  seqLen: number
  encoder: { W: number[]; b: number[] }
  decoder: { W: number[]; b: number[] }
  out: { W: number[]; b: number[] }
}

export class LstmAutoencoder {
  private enc: LstmLayer
  private dec: LstmLayer
  private Wout: Float64Array // D × H
  private bout: Float64Array // D
  private gWout: Float64Array
  private gbout: Float64Array
  private mWout: Float64Array
  private vWout: Float64Array
  private mbout: Float64Array
  private vbout: Float64Array
  private steps = 0

  constructor(
    readonly featureDim: number,
    readonly hidden: number,
    readonly seqLen: number,
    seed = 7,
  ) {
    const rng = makeRng(seed)
    this.enc = new LstmLayer(featureDim, hidden, rng)
    // The decoder is fed the latent at every step, so its input width is `hidden`.
    this.dec = new LstmLayer(hidden, hidden, rng)
    this.Wout = new Float64Array(featureDim * hidden)
    this.bout = zeros(featureDim)
    const scale = Math.sqrt(1 / hidden)
    for (let k = 0; k < this.Wout.length; k++) this.Wout[k] = rng.normal(scale)
    this.gWout = new Float64Array(featureDim * hidden)
    this.gbout = zeros(featureDim)
    this.mWout = new Float64Array(featureDim * hidden)
    this.vWout = new Float64Array(featureDim * hidden)
    this.mbout = zeros(featureDim)
    this.vbout = zeros(featureDim)
  }

  /** Reconstruct a sequence. `xs` must be seqLen × featureDim, standardised. */
  reconstruct(xs: Float64Array[]): Float64Array[] {
    const { hs: encHs } = this.enc.forward(xs)
    const z = encHs[encHs.length - 1]
    const decIn = xs.map(() => z) // latent repeated at every decoder step
    const { hs: decHs } = this.dec.forward(decIn)
    return decHs.map((h) => this.project(h))
  }

  private project(h: Float64Array): Float64Array {
    const { featureDim, hidden, Wout, bout } = this
    const y = new Float64Array(featureDim)
    for (let d = 0; d < featureDim; d++) {
      let s = bout[d]
      const row = d * hidden
      for (let k = 0; k < hidden; k++) s += Wout[row + k] * h[k]
      y[d] = s
    }
    return y
  }

  /** Mean squared reconstruction error of a standardised sequence. */
  reconstructionError(xs: Float64Array[]): number {
    const ys = this.reconstruct(xs)
    let sum = 0
    let n = 0
    for (let t = 0; t < xs.length; t++) {
      for (let d = 0; d < this.featureDim; d++) {
        const e = ys[t][d] - xs[t][d]
        sum += e * e
        n++
      }
    }
    return sum / n
  }

  /** Per-feature squared error, averaged over the sequence — the explanation. */
  perFeatureError(xs: Float64Array[]): number[] {
    const ys = this.reconstruct(xs)
    const out = new Array(this.featureDim).fill(0)
    for (let t = 0; t < xs.length; t++) {
      for (let d = 0; d < this.featureDim; d++) {
        const e = ys[t][d] - xs[t][d]
        out[d] += e * e
      }
    }
    return out.map((v) => v / xs.length)
  }

  /** Forward + backward over one sequence, accumulating gradients. Returns loss. */
  private accumulate(xs: Float64Array[]): number {
    const { featureDim, hidden } = this
    const T = xs.length

    // --- forward ---
    const { hs: encHs, caches: encCaches } = this.enc.forward(xs)
    const z = encHs[T - 1]
    const decIn: Float64Array[] = new Array(T).fill(z)
    const { hs: decHs, caches: decCaches } = this.dec.forward(decIn)
    const ys = decHs.map((h) => this.project(h))

    // --- loss + output-layer gradients ---
    let loss = 0
    const norm = T * featureDim
    const dDecHs: Float64Array[] = new Array(T)
    for (let t = 0; t < T; t++) {
      const dy = new Float64Array(featureDim)
      for (let d = 0; d < featureDim; d++) {
        const e = ys[t][d] - xs[t][d]
        loss += e * e
        dy[d] = (2 * e) / norm
      }
      const dh = zeros(hidden)
      for (let d = 0; d < featureDim; d++) {
        const g = dy[d]
        const row = d * hidden
        this.gbout[d] += g
        for (let k = 0; k < hidden; k++) {
          this.gWout[row + k] += g * decHs[t][k]
          dh[k] += this.Wout[row + k] * g
        }
      }
      dDecHs[t] = dh
    }

    // --- decoder BPTT: every step consumed the latent, so their input
    //     gradients all accumulate onto z ---
    const dDecIn = this.dec.backward(dDecHs, decCaches)
    const dz = zeros(hidden)
    for (let t = 0; t < T; t++) for (let k = 0; k < hidden; k++) dz[k] += dDecIn[t][k]

    // --- encoder BPTT: the only external gradient lands on h_T ---
    const dEncHs: Float64Array[] = new Array(T)
    for (let t = 0; t < T - 1; t++) dEncHs[t] = zeros(hidden)
    dEncHs[T - 1] = dz
    this.enc.backward(dEncHs, encCaches)

    return loss / norm
  }

  private zeroGrad() {
    this.enc.zeroGrad()
    this.dec.zeroGrad()
    this.gWout.fill(0)
    this.gbout.fill(0)
  }

  private adamOut(lr: number, t: number, clip: number, b1 = 0.9, b2 = 0.999, eps = 1e-8) {
    const bc1 = 1 - Math.pow(b1, t)
    const bc2 = 1 - Math.pow(b2, t)
    const step = (p: Float64Array, g: Float64Array, m: Float64Array, v: Float64Array) => {
      for (let k = 0; k < p.length; k++) {
        let gk = g[k]
        if (gk > clip) gk = clip
        else if (gk < -clip) gk = -clip
        m[k] = b1 * m[k] + (1 - b1) * gk
        v[k] = b2 * v[k] + (1 - b2) * gk * gk
        p[k] -= (lr * (m[k] / bc1)) / (Math.sqrt(v[k] / bc2) + eps)
      }
    }
    step(this.Wout, this.gWout, this.mWout, this.vWout)
    step(this.bout, this.gbout, this.mbout, this.vbout)
  }

  /** One mini-batch update. Gradients are averaged over the batch. */
  trainBatch(batch: Float64Array[][], lr: number, clip = 5): number {
    this.zeroGrad()
    let loss = 0
    for (const seq of batch) loss += this.accumulate(seq)
    const scale = 1 / batch.length
    for (const layer of [this.enc, this.dec]) {
      for (let k = 0; k < layer.gW.length; k++) layer.gW[k] *= scale
      for (let k = 0; k < layer.gb.length; k++) layer.gb[k] *= scale
    }
    for (let k = 0; k < this.gWout.length; k++) this.gWout[k] *= scale
    for (let k = 0; k < this.gbout.length; k++) this.gbout[k] *= scale

    this.steps++
    this.enc.adam(lr, this.steps, clip)
    this.dec.adam(lr, this.steps, clip)
    this.adamOut(lr, this.steps, clip)
    return loss / batch.length
  }

  serialise(): LstmAutoencoderWeights {
    const e = this.enc.serialise()
    const d = this.dec.serialise()
    return {
      featureDim: this.featureDim,
      hidden: this.hidden,
      seqLen: this.seqLen,
      encoder: { W: e.W, b: e.b },
      decoder: { W: d.W, b: d.b },
      out: { W: Array.from(this.Wout), b: Array.from(this.bout) },
    }
  }

  static from(w: LstmAutoencoderWeights): LstmAutoencoder {
    const m = new LstmAutoencoder(w.featureDim, w.hidden, w.seqLen)
    m.enc.load(w.encoder.W, w.encoder.b)
    m.dec.load(w.decoder.W, w.decoder.b)
    m.Wout.set(w.out.W)
    m.bout.set(w.out.b)
    return m
  }
}
