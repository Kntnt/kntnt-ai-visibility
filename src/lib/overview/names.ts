// The names of the metrics and of the kinds of comparison, in the page's
// language, for every part of the Overview that writes them.
import { m } from '#lib/paraglide/messages.js';
import type { ComparisonKind, Metric } from '#lib/server/metrics.ts';

const metricNames: Record<Metric, () => string> = {
	exposure: m.exposure_rate,
	mention: m.mention_rate,
	citation: m.citation_rate
};

/** A metric's name, such as "Mention rate". */
export const metricName = (metric: Metric): string => metricNames[metric]();

const comparisonNames: Record<ComparisonKind, () => string> = {
	year: m.comparison_year,
	previous: m.comparison_previous
};

/** A comparison's name, by its kind, such as "Same dates a year earlier". */
export const comparisonName = (kind: ComparisonKind): string => comparisonNames[kind]();
