// The 95% intervals that give the metrics their margins of error.

/** A range of shares, from 0 to 1, or of differences between them. */
export interface Interval {
	low: number;
	high: number;
}

/** The standard normal deviate for 95% confidence on both sides. */
const z = 1.959963984540054;

/**
 * Wilson's score interval at 95% for a share of `count` in `basis`, which
 * holds even for few answers and for shares close to 0 or 1: method 3 in
 * Newcombe, "Two-sided confidence intervals for the single proportion:
 * comparison of seven methods", Statistics in Medicine 17 (1998).
 */
export function wilson(count: number, basis: number): Interval {
	const share = count / basis;
	const denominator = 1 + z ** 2 / basis;
	const centre = (share + z ** 2 / (2 * basis)) / denominator;
	const half =
		(z / denominator) * Math.sqrt((share * (1 - share)) / basis + z ** 2 / (4 * basis ** 2));
	// Rounding must not take it past 0 or 1.
	return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/**
 * Newcombe's hybrid score interval at 95% for the difference between two
 * independent shares, `count` in `basis` less `otherCount` in `otherBasis`,
 * from their Wilson intervals: method 10 in Newcombe, "Interval estimation for
 * the difference between independent proportions: comparison of eleven
 * methods", Statistics in Medicine 17 (1998).
 */
export function newcombe(
	count: number,
	basis: number,
	otherCount: number,
	otherBasis: number
): Interval {
	const share = count / basis;
	const otherShare = otherCount / otherBasis;
	const one = wilson(count, basis);
	const other = wilson(otherCount, otherBasis);
	const difference = share - otherShare;
	const below = Math.sqrt((share - one.low) ** 2 + (other.high - otherShare) ** 2);
	const above = Math.sqrt((one.high - share) ** 2 + (otherShare - other.low) ** 2);
	// Rounding must not take it past -1 or 1.
	return { low: Math.max(-1, difference - below), high: Math.min(1, difference + above) };
}
