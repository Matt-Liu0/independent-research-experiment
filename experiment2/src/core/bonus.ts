/**
 * 100 points (Bramble) or coins (Stride) = $0.30 (Nov 13, 2026: the bonus is kept to about $0 to $3).
 * Balances move in steps of 50, so every balance converts to whole cents.
 */
export const CENTS_PER_100_POINTS = 30

export function bonusDollars(points: number): number {
  return Math.round((points * CENTS_PER_100_POINTS) / 100) / 100
}

/** The session bonus: both apps' balances added, then converted to whole cents. */
export function totalBonus(...balances: number[]): number {
  const points = balances.reduce((sum, b) => sum + b, 0)
  return Math.round((points * CENTS_PER_100_POINTS) / 100) / 100
}
