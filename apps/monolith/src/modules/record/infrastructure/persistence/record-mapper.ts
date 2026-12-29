/**
 * 记录行与契约行之间的边界。
 *
 * 这是**唯一**允许知道契约行形状的文件之一（另一个是仓储实现本身）：
 * 领域层用 `RecordRow`（`domain/record/record-row.ts`），契约用
 * `UserRecord` / `UserRecordAttachment`，两者在这里互转。
 *
 * 为什么要转而不是直接用契约类型：`ddd-application-no-direct-prisma` 禁止
 * `application/**` import 生成物；而读模型与 presenter 都消费 `RecordRow`。
 * 显式写一遍列，也顺带让「新增列」变成一次编译错误而不是静默漏读。
 *
 * `occurredAt` 在契约行上是 `YYYY-MM-DD` 字符串，领域行仍用 `Date`。
 */
import { dateOnlyFromDb } from '../../../../prisma/index.js';
import type {
  RecordAttachmentKind,
  RecordKind,
  UserRecord,
  UserRecordAttachment,
} from '../../../../common/contracts/prisma.js';
import { asDailyRecordKind } from '../../domain/record/record-kind.js';
import type {
  RecordAttachmentRow,
  RecordRow,
} from '../../domain/record/record-row.js';

export type RecordDbRow = UserRecord & {
  attachments: readonly UserRecordAttachment[];
};

/** 契约行 → 领域行。未知 kind 一律按 `note` 收敛（不该发生的库损坏）。 */
export function toRecordRow(row: RecordDbRow): RecordRow {
  return {
    id: row.id,
    userId: row.userId,
    eventId: row.eventId,
    kind: asDailyRecordKind(row.kind) ?? 'note',
    occurredAt: dateOnlyFromDb(row.occurredAt),
    occurredTime: row.occurredTime,
    title: row.title,
    value: row.value,
    unit: row.unit,
    note: row.note,
    payload: row.payload,
    source: row.source,
    mealAnalysisStatus: row.mealAnalysisStatus,
    mealAnalysisUpdatedAt: row.mealAnalysisUpdatedAt,
    mealAnalysisFailureReason: row.mealAnalysisFailureReason,
    mealHeadline: row.mealHeadline,
    mealCalorieMin: row.mealCalorieMin,
    mealCalorieMax: row.mealCalorieMax,
    mealCalorieBucket: row.mealCalorieBucket,
    mealSourceRevision: row.mealSourceRevision,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    attachments: row.attachments.map((attachment): RecordAttachmentRow => ({
      id: attachment.id,
      kind: attachment.kind,
      objectKey: attachment.objectKey,
      bucket: attachment.bucket,
      provider: attachment.provider,
      fileName: attachment.fileName,
      contentType: attachment.contentType,
      sizeBytes: attachment.sizeBytes,
      width: attachment.width,
      height: attachment.height,
      publicUrl: attachment.publicUrl,
      createdAt: attachment.createdAt,
    })),
  };
}

/** 领域 kind → 契约 enum 值。未知值按 `note` 收敛。 */
export function toDbKind(kind: string): RecordKind {
  return asDailyRecordKind(kind) ?? 'note';
}

export function isRecordAttachmentKind(
  kind: string,
): kind is RecordAttachmentKind {
  return kind === 'image';
}
