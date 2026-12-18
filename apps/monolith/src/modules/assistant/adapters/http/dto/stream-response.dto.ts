import { z } from 'zod';
import { assistantProposedActionSchema } from './proposed-action.dto.js';
import { assistantMessageGeneratedBySchema } from './conversation-response.dto.js';

/**
 * Standard Schema (zod 4) for the client-facing projection of tool metadata
 * included in an assistant SSE result. Replaces the former
 * `AssistantToolDetailDto` response class, which deliberately differed from
 * the internal execution envelope.
 */
export const assistantToolDetailSchema = z.object({
  name: z.string().describe('Tool name used during generation.'),
  label: z
    .string()
    .nullable()
    .optional()
    .describe('Optional display subject, e.g. the resolved product name.'),
  coverage: z
    .object({
      status: z.enum(['complete', 'partial', 'empty']),
      reason: z.string().nullable(),
    })
    .nullish()
    .describe('Optional result envelope coverage.'),
  confidence: z
    .object({
      level: z.enum(['high', 'medium', 'low']),
      reason: z.string(),
    })
    .nullish()
    .describe('Optional result envelope confidence.'),
  ambiguities: z
    .array(z.string())
    .optional()
    .describe('Optional result envelope ambiguities.'),
  source: z
    .object({
      tool: z.string(),
      generatedAt: z.string(),
      tables: z.array(z.string()),
    })
    .nullish()
    .describe('Optional result envelope source meta.'),
  disclaimer: z
    .string()
    .nullable()
    .optional()
    .describe('Optional medical knowledge disclaimer from the tool result.'),
  confidenceNote: z
    .string()
    .optional()
    .describe(
      'Optional stored summary confidence note shown as data-as-of copy.',
    ),
  sourceVersion: z
    .string()
    .optional()
    .describe(
      'Optional stored summary source version shown when no note exists.',
    ),
  citations: z
    .array(
      z.object({
        id: z
          .string()
          .describe(
            'Provenance id naming the source row the assertion came from.',
          ),
        entityType: z.string().optional(),
        sourceDocument: z.string().optional(),
        sourceLocation: z.string().optional(),
        sourceQuote: z.string().optional(),
        activityId: z.string().nullable().optional(),
        agentId: z.string().nullable().optional(),
        confidence: z.number().nullable().optional(),
        sequenceId: z.number().nullable().optional(),
        checksum: z.string().nullable().optional(),
        parentEntityId: z.string().nullable().optional(),
      }),
    )
    .optional()
    .describe(
      'Optional provenance citations: one per assertion the tool result rests on.',
    ),
  executedQuery: z
    .string()
    .optional()
    .describe(
      'Optional executed query (Cypher) for graph-backed tools, so the answer can be reviewed rather than taken on trust.',
    ),
});

/** Strongly typed client-facing projection of tool metadata. */
export type AssistantToolDetailDto = z.infer<typeof assistantToolDetailSchema>;

/**
 * Standard Schema (zod 4) for an incremental assistant text chunk emitted as
 * an SSE event. Replaces the former `AssistantStreamChunkDto` response class.
 */
export const assistantStreamChunkSchema = z.object({
  content: z
    .string()
    .describe('Incremental assistant text chunk for SSE rendering.'),
});

/** Strongly typed assistant text chunk for SSE rendering. */
export type AssistantStreamChunkDto = z.infer<
  typeof assistantStreamChunkSchema
>;

/**
 * Standard Schema (zod 4) for the final assistant message data carried by an
 * SSE `result` event. Replaces the former `AssistantMessageDataDto` response
 * class.
 */
export const assistantMessageDataSchema = z.object({
  conversationId: z
    .string()
    .describe('Persisted conversation identifier for this assistant reply.'),
  role: z
    .literal('assistant')
    .describe('Final assistant role for the generated reply.'),
  content: z.string().describe('Full final Markdown-friendly assistant reply.'),
  usedTools: z
    .array(z.string())
    .describe(
      'Tool names actually used during generation. Allowed values follow the assistant tool contract.',
    ),
  generatedBy: assistantMessageGeneratedBySchema
    .nullable()
    .describe('Model provenance for this generated reply.'),
  generatedAt: z
    .string()
    .describe('ISO-8601 timestamp for the final assistant reply.'),
  proposedActions: z
    .array(assistantProposedActionSchema)
    .optional()
    .describe(
      'Optional proposal-only write intents that still require explicit client confirmation.',
    ),
  toolApprovals: z
    .array(
      z.object({
        approvalId: z.string(),
        toolName: z.string(),
        summary: z.string(),
        fingerprint: z.string().optional(),
        kind: z.enum(['runner', 'connector']).optional(),
      }),
    )
    .optional()
    .describe(
      'Optional runner/connector tool approvals that need an in-app allow/deny card.',
    ),
  toolDetails: z.array(assistantToolDetailSchema).optional(),
});

/** Strongly typed final assistant message data of an SSE `result` event. */
export type AssistantMessageDataDto = z.infer<
  typeof assistantMessageDataSchema
>;

/**
 * Standard Schema (zod 4) for the body returned by
 * `POST /assistant/latest/clear`. Replaces the former
 * `AssistantClearResultDataDto` response class.
 */
export const assistantClearResultDataSchema = z.object({
  cleared: z.boolean().describe('Whether the latest conversation was cleared.'),
  archivedConversationId: z
    .string()
    .nullable()
    .describe('The archived conversation id, or null when none existed.'),
});

/** Strongly typed result of clearing the latest assistant conversation. */
export type AssistantClearResultDataDto = z.infer<
  typeof assistantClearResultDataSchema
>;

/**
 * Backwards-compatible response alias for `POST /assistant/latest/clear`;
 * identical to {@link AssistantClearResultDataDto} on the wire.
 */
export type AssistantClearResultResponseDto = AssistantClearResultDataDto;

/**
 * Standard Schema (zod 4) describing the parsed JSON `data` payloads of the
 * assistant SSE contract. Replaces the former `AssistantStreamResultDto`
 * documentation class — the HTTP body itself is `text/event-stream`, so this
 * schema is documentation/typing only and is never used for outbound
 * serialization.
 */
export const assistantStreamResultSchema = z.object({
  event: z.enum(['chunk', 'result', 'error', 'done']),
  data: z
    .record(z.string(), z.unknown())
    .describe(
      'SSE payload object. event=chunk => { content }, event=result => AssistantMessageDataDto-like object, event=error => { type, title, detail, code, retryable?, retryAfter?, status }, event=done => {}.',
    ),
});

/** Strongly typed parsed SSE frame of the assistant stream contract. */
export type AssistantStreamResultDto = z.infer<
  typeof assistantStreamResultSchema
>;
