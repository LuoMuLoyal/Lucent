/**
 * SuperAgent-shaped wake dispatch domain types.
 *
 * No Prisma, no Nest, no IO. Application services mutate these shapes through
 * {@link AgentDispatchStore}; infrastructure maps them to rows.
 */

export const AGENT_SOURCES = [
  'reminder',
  'record',
  'health_event',
  'assistant_chat',
  'system',
] as const;

export type AgentSource = (typeof AGENT_SOURCES)[number];

export const TRIGGER_DISPOSITIONS = [
  'pending',
  'filtered',
  'queued',
  'in_eval',
  'decided',
  'routed',
  /** Delivered to an Assignment / Worker. */
  'delivered',
] as const;

export type TriggerDisposition = (typeof TRIGGER_DISPOSITIONS)[number];

export const EVAL_STATUSES = [
  'open',
  'delivered',
  'decided',
  'expired',
  'unavailable',
] as const;

export type EvalStatus = (typeof EVAL_STATUSES)[number];

export const EVAL_DECISIONS = [
  'accept',
  'ignore',
  'stop',
  'unavailable',
] as const;

export type EvalDecision = (typeof EVAL_DECISIONS)[number];

export const MANDATE_VIAS = [
  'addressed',
  'followup',
  'admission',
  'bot',
] as const;

export type MandateVia = (typeof MANDATE_VIAS)[number];

export const TICKET_STAGES = ['open', 'blocked', 'ended'] as const;

export type TicketStage = (typeof TICKET_STAGES)[number];

export const ASSIGNMENT_STATUSES = [
  'pending',
  'running',
  'waiting_person',
  'ended',
] as const;

export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const REPORT_KINDS = [
  'progress',
  'blocked',
  'failed',
  'ready',
  'dropped',
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export const SUBSCRIPTION_KINDS = ['followup', 'context'] as const;

export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number];

export interface AgentThreadRecord {
  readonly id: string;
  readonly userId: string;
  readonly key: string;
  readonly source: string;
  readonly meta: Readonly<Record<string, unknown>> | null;
  readonly expiredEvalCount: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AgentTriggerRecord {
  readonly id: string;
  readonly userId: string;
  readonly threadId: string;
  readonly source: string;
  readonly sourceEventId: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly disposition: TriggerDisposition;
  readonly filterReason: string | null;
  readonly receivedAt: Date;
}

export interface AgentEvalRecord {
  readonly id: string;
  readonly userId: string;
  readonly threadId: string;
  readonly triggerIds: readonly string[];
  readonly primaryTriggerId: string;
  readonly status: EvalStatus;
  readonly candidateDeliveredAt: Date | null;
  readonly deadlineAt: Date | null;
  readonly decision: EvalDecision | null;
  readonly decisionReason: Readonly<Record<string, unknown>> | null;
  readonly decidedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AgentTicketRecord {
  readonly id: string;
  readonly userId: string;
  readonly evalId: string;
  readonly originTriggerId: string;
  readonly mandateVia: MandateVia;
  readonly mandateMeta: Readonly<Record<string, unknown>> | null;
  readonly stage: TicketStage;
  readonly workerSessionId: string | null;
  readonly endedAt: Date | null;
  readonly endedOutcome: string | null;
  readonly endedReason: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ReceiveTriggerInput {
  readonly userId: string;
  readonly source: string;
  readonly sourceEventId: string;
  readonly threadKey: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly threadMeta?: Readonly<Record<string, unknown>> | null;
  readonly receivedAt?: Date;
}

export type ReceiveResult = 'stored' | 'duplicate' | 'routed';

export interface AgentSubscriptionRecord {
  readonly ticketId: string;
  readonly threadId: string;
  readonly kind: SubscriptionKind;
  readonly createdAt: Date;
}

export interface AgentAssignmentRecord {
  readonly id: string;
  readonly ticketId: string;
  readonly status: AssignmentStatus;
  readonly startedAt: Date | null;
  readonly endedAt: Date | null;
  readonly latestReportKind: ReportKind | null;
  readonly latestReport: Readonly<Record<string, unknown>> | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Single outbound message — Workers never talk to users directly. */
export interface TicketOutboundMessage {
  readonly userId: string;
  readonly ticketId: string;
  readonly assignmentId: string;
  readonly kind: ReportKind;
  readonly body: Readonly<Record<string, unknown>>;
}
