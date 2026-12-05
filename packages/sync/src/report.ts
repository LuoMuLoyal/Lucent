/** What one sync run produced. */

export interface Report {
  /** Pages written, by rule label. */
  bySection: Map<string, number>
  written: number
  /** Files seen but excluded because they are not published pages. */
  skipped: number
  warnings: string[]
  /** Files copied from `content/nav/` over the synced tree. */
  navCopied: number
  /** Error code pages generated from the problem catalog, index excluded. */
  errorCodes: number
  /** Markdown files copied verbatim into `public/okf/` as the raw bundle. */
  rawBundleFiles: number
  /** Routes listed in `public/llms.txt`. */
  llmsEntries: number
}

export function createReport(): Report {
  return {
    bySection: new Map(),
    written: 0,
    skipped: 0,
    warnings: [],
    navCopied: 0,
    errorCodes: 0,
    rawBundleFiles: 0,
    llmsEntries: 0,
  }
}

/** Print the run summary. */
export function printReport(report: Report): void {
  const width = Math.max(...[...report.bySection.keys()].map((key) => key.length), 10)

  console.log('\nSynced pages:')
  for (const [label, count] of [...report.bySection.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`  ${label.padEnd(width)}  ${String(count).padStart(4)}`)
  }

  console.log(`\n  written ${report.written} · skipped ${report.skipped} · nav ${report.navCopied}`)
  if (report.errorCodes > 0) {
    console.log(`  error codes ${report.errorCodes} pages + index`)
  }
  console.log(`  agent surface: llms.txt ${report.llmsEntries} routes · raw bundle ${report.rawBundleFiles} files`)

  if (report.warnings.length > 0) {
    console.log(`\nWarnings (${report.warnings.length}):`)
    for (const warning of report.warnings) console.log(`  - ${warning}`)
  }
}
