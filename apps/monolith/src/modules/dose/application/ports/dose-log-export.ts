import type { DoseLogRecord } from '../../domain/dose-log/dose-logs.js';

/**
 * Export-only reader for the user's own dose logs (data portability).
 *
 * Separate from the capped cross-context reader port: a portability export
 * must return the complete history rather than a 500-row window.
 */
export abstract class DoseLogExportReaderPort {
  /** Every non-deleted dose log for the user, ordered by schedule then creation. */
  abstract listAllForExport(userId: string): Promise<DoseLogRecord[]>;
}
