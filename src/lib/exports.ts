// The files of the exports, which a user downloads from the Overview, by the
// names that their addresses and file names give them.

/** The files: the daily counts. */
export const exportFiles = ['daily-counts'] as const;

/** A file of the exports. */
export type ExportFile = (typeof exportFiles)[number];
