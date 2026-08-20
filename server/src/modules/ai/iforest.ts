/**
 * Isolation Forest — SCHMF Layer 4 (§III, Intelligence Layer).
 *
 * A faithful implementation of Liu, Ting & Zhou (ICDM 2008), "Isolation
 * Forest": an ensemble of random binary trees that isolate points by splitting
 * on a random feature at a random value. Anomalies need fewer splits to isolate,
 * so their expected path length is short, and
 *
 *     s(x, n) = 2 ^ ( − E[h(x)] / c(n) )
 *
 * maps that path length onto (0, 1), where s → 1 is a clear anomaly and
 * s ≈ 0.5 means the point is indistinguishable from the training distribution.
 *
 * Why this model earns its place next to the LSTM: the autoencoder learns the
 * *temporal shape* of healthy physiology and so catches a slow prodromal drift,
 * but it needs a full sequence and it only recognises deviations from patterns
 * it was trained on. The forest scores a single feature vector instantly and is
 * genuinely unsupervised over the joint feature distribution — it flags an
 * animal that has wandered somewhere no healthy animal has ever been, including
 * conditions that are not FMD at all. The paper fuses them for that reason.
 *
 * The implementation is exact, not approximate: subsampling without
 * replacement, height limit ⌈log₂ ψ⌉, and the harmonic-number path-length
 * correction c(n) for nodes truncated by that limit.
 */

type Node =
  | { kind: 'leaf'; size: number }
  | { kind: 'split'; feature: number; value: number; left: Node; right: Node }

export type IsolationForestModel = {
  trees: Node[]
  subsampleSize: number
  featureDim: number
}

/** Euler–Mascheroni constant, for the harmonic-number approximation. */
const EULER = 0.5772156649015329

/**
 * c(n): the average path length of an unsuccessful search in a binary search
 * tree of n points — the normalising constant that makes scores comparable
 * across subsample sizes.
 */
export function averagePathLength(n: number): number {
  if (n <= 1) return 0
  if (n === 2) return 1
  return 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n
}

function buildTree(
  data: number[][],
  indices: number[],
  depth: number,
  heightLimit: number,
  rng: () => number,
  featureDim: number,
): Node {
  if (depth >= heightLimit || indices.length <= 1) {
    return { kind: 'leaf', size: indices.length }
  }

  // Choose a random feature that actually varies within this node; a constant
  // feature cannot split anything and would waste the level.
  const candidates: number[] = []
  for (let f = 0; f < featureDim; f++) {
    let min = Infinity
    let max = -Infinity
    for (const i of indices) {
      const v = data[i][f]
      if (v < min) min = v
      if (v > max) max = v
    }
    if (max > min) candidates.push(f)
  }
  if (candidates.length === 0) return { kind: 'leaf', size: indices.length }

  const feature = candidates[Math.floor(rng() * candidates.length)]
  let min = Infinity
  let max = -Infinity
  for (const i of indices) {
    const v = data[i][feature]
    if (v < min) min = v
    if (v > max) max = v
  }
  const value = min + rng() * (max - min)

  const left: number[] = []
  const right: number[] = []
  for (const i of indices) (data[i][feature] < value ? left : right).push(i)

  // A degenerate split (everything on one side) can happen when `value` lands
  // exactly on the minimum; treat it as a leaf rather than recursing forever.
  if (left.length === 0 || right.length === 0) return { kind: 'leaf', size: indices.length }

  return {
    kind: 'split',
    feature,
    value,
    left: buildTree(data, left, depth + 1, heightLimit, rng, featureDim),
    right: buildTree(data, right, depth + 1, heightLimit, rng, featureDim),
  }
}

/** Path length of `x` in one tree, plus the c(size) correction at the leaf. */
function pathLength(node: Node, x: number[], depth = 0): number {
  if (node.kind === 'leaf') return depth + averagePathLength(node.size)
  return x[node.feature] < node.value
    ? pathLength(node.left, x, depth + 1)
    : pathLength(node.right, x, depth + 1)
}

export type TrainOptions = {
  trees?: number
  /** ψ in the paper. 256 is the authors' recommended default. */
  subsampleSize?: number
  seed?: number
}

export function trainIsolationForest(
  data: number[][],
  opts: TrainOptions = {},
): IsolationForestModel {
  if (data.length === 0) throw new Error('trainIsolationForest: no data')
  const nTrees = opts.trees ?? 128
  const psi = Math.min(opts.subsampleSize ?? 256, data.length)
  const featureDim = data[0].length
  const heightLimit = Math.ceil(Math.log2(Math.max(2, psi)))

  let s = (opts.seed ?? 1337) % 2147483647
  if (s <= 0) s += 2147483646
  const rng = () => ((s = (s * 16807) % 2147483647), (s - 1) / 2147483646)

  const trees: Node[] = []
  for (let t = 0; t < nTrees; t++) {
    // Subsample WITHOUT replacement — a partial Fisher–Yates on an index list.
    const idx = Array.from({ length: data.length }, (_, i) => i)
    for (let i = 0; i < psi; i++) {
      const j = i + Math.floor(rng() * (idx.length - i))
      ;[idx[i], idx[j]] = [idx[j], idx[i]]
    }
    trees.push(buildTree(data, idx.slice(0, psi), 0, heightLimit, rng, featureDim))
  }
  return { trees, subsampleSize: psi, featureDim }
}

/** Anomaly score in (0, 1). ≈0.5 = indistinguishable from normal, →1 = anomaly. */
export function isolationScore(model: IsolationForestModel, x: number[]): number {
  let total = 0
  for (const tree of model.trees) total += pathLength(tree, x)
  const expected = total / model.trees.length
  return Math.pow(2, -expected / averagePathLength(model.subsampleSize))
}
