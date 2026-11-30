/** What one sync run produced. */

export interface Report {
  /** Pages written, by rule label. */
  bySection: Map<string, number>
  written: number
  /** Files seen but excluded by a rule filter or a missing README. */
  skipped: number
  warnings: string[]
  /** Files copied from `content/nav/` over the synced tree. */
  navCopied: number
  /** compodoc files copied into `public/`. */
  compodocCopied: number
}

export function createReport(): Report {
  return {
    bySection: new Map(),
    written: 0,
    skipped: 0,
    warnings: [],
    navCopied: 0,
    compodocCopied: 0,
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
  if (report.compodocCopied > 0) {
    console.log(`  compodoc ${report.compodocCopied} files`)
  }

  if (report.warnings.length > 0) {
    console.log(`\nWarnings (${report.warnings.length}):`)
    for (const warning of report.warnings) console.log(`  - ${warning}`)
  }
}
