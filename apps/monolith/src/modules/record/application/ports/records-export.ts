import type { RecordItem } from '../read_models/record-list.js';

/**
 * Export-only reader for the user's own records (data portability).
 *
 * Separate from `DailyRecordReaderPort`: that port caps every query at
 * `MAX_READER_FACTS` because it exists for cross-context inference, whereas a
 * portability export must be complete. Keeping the unbounded read behind its
 * own token prevents an AI pipeline caller from accidentally acquiring it.
 */
export abstract class DailyRecordExportReaderPort {
  /** Every non-deleted record for the user, ordered by date then creation. */
  abstract listAllForExport(userId: string): Promise<RecordItem[]>;
}
