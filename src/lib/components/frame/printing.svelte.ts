/**
 * Whether the page is being printed: from the browser's `beforeprint` to its
 * `afterprint`, which the print frame follows. What the style sheet can't lay
 * out for paper, such as a chart, which is drawn to the width it measures,
 * reads it to draw itself as it prints.
 */
export const printing = $state({ now: false });
