import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { RedisService } from '../../../../common/redis/redis.service.js';

export type ApprovalDecision = 'allow-once' | 'allow-always' | 'deny';

export type PendingToolApproval = {
  id: string;
  userId: string;
  kind: 'runner' | 'connector';
  /** Runner device id or connector id. */
  targetId: string;
  toolName: string;
  /** system.run fingerprint / connector tool arg hash. */
  fingerprint: string;
  summary: string;
  args: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
};

export type GrantedApproval = {
  decision: 'allow-once' | 'allow-always';
  fingerprint: string;
  targetId: string;
  toolName: string;
  expiresAt: string;
};

const PENDING_TTL_SECONDS = 900;
const GRANT_ONCE_TTL_SECONDS = 300;
const GRANT_ALWAYS_TTL_SECONDS = 2_592_000;
const MS_PER_SECOND = 1000;

/**
 * Server-side tool approvals. Model-supplied `approved` / `approvalDecision`
 * are never trusted — only grants stored here may unlock ask-tier runs.
 */
@Injectable()
export class RunnerApprovals {
  private readonly logger = new Logger(RunnerApprovals.name);
  /** Fallback when Redis is down (single-instance only). */
  private readonly localPending = new Map<string, PendingToolApproval>();
  private readonly localGrants = new Map<string, GrantedApproval>();

  constructor(private readonly redis: RedisService) {}

  static fingerprintArgs(
    toolName: string,
    args: Record<string, unknown>,
  ): string {
    if (toolName === 'system_run' || toolName === 'system.run') {
      return systemRunFingerprint(args);
    }
    const normalized = stableJson(args);
    return createHash('sha256')
      .update(`${toolName}\n${normalized}`)
      .digest('hex');
  }

  async createPending(input: {
    userId: string;
    kind: 'runner' | 'connector';
    targetId: string;
    toolName: string;
    fingerprint: string;
    summary: string;
    args: Record<string, unknown>;
  }): Promise<PendingToolApproval> {
    const now = Date.now();
    const pending: PendingToolApproval = {
      id: randomUUID(),
      userId: input.userId,
      kind: input.kind,
      targetId: input.targetId,
      toolName: input.toolName,
      fingerprint: input.fingerprint,
      summary: input.summary,
      args: input.args,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(
        now + PENDING_TTL_SECONDS * MS_PER_SECOND,
      ).toISOString(),
    };
    await this.writePending(pending);
    return pending;
  }

  async getPending(
    userId: string,
    approvalId: string,
  ): Promise<PendingToolApproval | null> {
    const pending = await this.readPending(approvalId);
    if (!pending || pending.userId !== userId) return null;
    if (Date.parse(pending.expiresAt) <= Date.now()) {
      await this.deletePending(approvalId);
      return null;
    }
    return pending;
  }

  async decide(input: {
    userId: string;
    approvalId: string;
    decision: ApprovalDecision;
  }): Promise<PendingToolApproval | null> {
    const pending = await this.getPending(input.userId, input.approvalId);
    if (!pending) return null;

    await this.deletePending(pending.id);
    if (input.decision === 'deny') {
      return pending;
    }

    const ttl =
      input.decision === 'allow-always'
        ? GRANT_ALWAYS_TTL_SECONDS
        : GRANT_ONCE_TTL_SECONDS;
    const grant: GrantedApproval = {
      decision: input.decision,
      fingerprint: pending.fingerprint,
      targetId: pending.targetId,
      toolName: pending.toolName,
      expiresAt: new Date(Date.now() + ttl * MS_PER_SECOND).toISOString(),
    };
    await this.writeGrant(input.userId, grant, ttl);
    return pending;
  }

  /**
   * Returns a prior decision to inject into runner params when a grant matches.
   * Consumes allow-once grants.
   */
  async takeGrant(input: {
    userId: string;
    targetId: string;
    toolName: string;
    fingerprint: string;
  }): Promise<'allow-once' | 'allow-always' | null> {
    const grant = await this.readGrant(
      input.userId,
      input.targetId,
      input.toolName,
      input.fingerprint,
    );
    if (!grant) return null;
    if (Date.parse(grant.expiresAt) <= Date.now()) {
      await this.deleteGrant(
        input.userId,
        input.targetId,
        input.toolName,
        input.fingerprint,
      );
      return null;
    }
    if (grant.decision === 'allow-once') {
      await this.deleteGrant(
        input.userId,
        input.targetId,
        input.toolName,
        input.fingerprint,
      );
    }
    return grant.decision;
  }

  private pendingKey(id: string): string {
    return `lucent:approval:pending:${id}`;
  }

  private grantKey(
    userId: string,
    targetId: string,
    toolName: string,
    fingerprint: string,
  ): string {
    return `lucent:approval:grant:${userId}:${targetId}:${toolName}:${fingerprint}`;
  }

  private async writePending(pending: PendingToolApproval): Promise<void> {
    this.localPending.set(pending.id, pending);
    if (!this.redis.isAvailable) return;
    try {
      await this.redis.setex(
        this.pendingKey(pending.id),
        PENDING_TTL_SECONDS,
        JSON.stringify(pending),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `approval pending write failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async readPending(id: string): Promise<PendingToolApproval | null> {
    if (this.redis.isAvailable) {
      try {
        const raw = await this.redis.get(this.pendingKey(id));
        if (raw) return JSON.parse(raw) as PendingToolApproval;
      } catch (error: unknown) {
        this.logger.warn(
          `approval pending read failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return this.localPending.get(id) ?? null;
  }

  private async deletePending(id: string): Promise<void> {
    this.localPending.delete(id);
    if (!this.redis.isAvailable) return;
    try {
      await this.redis.del(this.pendingKey(id));
    } catch (error: unknown) {
      this.logger.warn(
        `approval pending delete failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async writeGrant(
    userId: string,
    grant: GrantedApproval,
    ttlSeconds: number,
  ): Promise<void> {
    const key = this.grantKey(
      userId,
      grant.targetId,
      grant.toolName,
      grant.fingerprint,
    );
    this.localGrants.set(key, grant);
    if (!this.redis.isAvailable) return;
    try {
      await this.redis.setex(key, ttlSeconds, JSON.stringify(grant));
    } catch (error: unknown) {
      this.logger.warn(
        `approval grant write failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async readGrant(
    userId: string,
    targetId: string,
    toolName: string,
    fingerprint: string,
  ): Promise<GrantedApproval | null> {
    const key = this.grantKey(userId, targetId, toolName, fingerprint);
    if (this.redis.isAvailable) {
      try {
        const raw = await this.redis.get(key);
        if (raw) return JSON.parse(raw) as GrantedApproval;
      } catch (error: unknown) {
        this.logger.warn(
          `approval grant read failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return this.localGrants.get(key) ?? null;
  }

  private async deleteGrant(
    userId: string,
    targetId: string,
    toolName: string,
    fingerprint: string,
  ): Promise<void> {
    const key = this.grantKey(userId, targetId, toolName, fingerprint);
    this.localGrants.delete(key);
    if (!this.redis.isAvailable) return;
    try {
      await this.redis.del(key);
    } catch (error: unknown) {
      this.logger.warn(
        `approval grant delete failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/**
 * Must match Go `sysrun.Fingerprint` (argv + cwd + sorted env) so grants
 * keyed from the runner's planHash validate on retry.
 */
function systemRunFingerprint(args: Record<string, unknown>): string {
  const argv = Array.isArray(args['command'])
    ? args['command'].map(String)
    : [];
  const cwd = typeof args['cwd'] === 'string' ? args['cwd'] : '';
  const envRaw = args['env'];
  const env: Record<string, string> = {};
  if (envRaw !== null && typeof envRaw === 'object' && !Array.isArray(envRaw)) {
    for (const [key, value] of Object.entries(
      envRaw as Record<string, unknown>,
    )) {
      if (typeof value === 'string') env[key] = value;
    }
  }
  const keys = Object.keys(env).sort();
  const normalized: Record<string, string> = {};
  for (const key of keys) {
    const value = env[key];
    if (value !== undefined) normalized[key] = value;
  }
  const raw = JSON.stringify({ argv, cwd, env: normalized });
  return createHash('sha256').update(raw).digest('hex');
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    return Object.fromEntries(
      entries.map(([key, nested]) => [key, sortValue(nested)]),
    );
  }
  return value;
}
