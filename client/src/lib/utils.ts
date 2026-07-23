import { clsx, type ClassValue } from 'clsx'

export function cx(...inputs: ClassValue[]) {
  return clsx(inputs)
}

export const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n)

/** Deterministic pseudo-random from a seed — stable telemetry without flicker. */
export function seeded(seed: number) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v))
