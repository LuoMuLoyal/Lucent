import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { LlmRuntimeService } from '../../../../llm-runtime/index.js';
import { RunnerStickyRouting } from '../../../runner/application/services/sticky-routing.js';
import { WAKE_SLEEP_GUARD } from '../../domain/policies/sleep-guard.js';
import {
  WorkerRuntime,
  type WorkerTurnInput,
  type WorkerTurnReport,
} from '../ports/worker-runtime.js';
import { StubWorkerRuntime } from './stub-worker-runtime.js';

/**
 * Light Worker: one chat turn summarizing Triggers (no tools).
 * Falls back to {@link StubWorkerRuntime} when chat LLM is not configured.
 * Full graph/deepagents stays in assistant — Tickets must not import it
 * (Reminder → Tickets would cycle through Assistant → Reminder).
 * Online runners are injected as context only; tool execution stays on the
 * assistant CompositeExternalMcp path.
 */
@Injectable()
export class LlmWorkerRuntime extends WorkerRuntime {
  private readonly logger = new Logger(LlmWorkerRuntime.name);
  private readonly stub = new StubWorkerRuntime();

  constructor(
    private readonly llm: LlmRuntimeService,
    @Optional() private readonly sticky?: RunnerStickyRouting,
  ) {
    super();
  }

  async run(input: WorkerTurnInput): Promise<WorkerTurnReport> {
    if (!this.llm.hasRoleConfig('chat')) {
      return this.stub.run(input);
    }
    try {
      const model = this.llm.requireChatModel('chat', {
        temperature: 0,
        timeout: 30_000,
        maxRetries: 1,
      });
      const payload = input.triggers.map((t) => ({
        id: t.id,
        source: t.source,
        payload: t.payload,
      }));
      const runnerNote = await this.onlineRunnerNote(input.userId);
      const response = await model.invoke([
        new SystemMessage(
          [
            WAKE_SLEEP_GUARD,
            'You are a ticket worker. Read the triggers and reply with ONLY JSON:',
            '{"kind":"ready"|"failed"|"blocked","summary":"short string"}',
            'No tools. No markdown. Prefer kind=ready when the triggers are clear.',
            'Do not claim to run shell or read files; Light Worker cannot invoke runners.',
            runnerNote,
          ]
            .filter((part) => part.length > 0)
            .join(' '),
        ),
        new HumanMessage(
          JSON.stringify({ workerSessionId: input.workerSessionId, payload }),
        ),
      ]);
      const text = messageText(response.content);
      const parsed = parseWorkerJson(text);
      if (parsed == null) {
        return {
          kind: 'failed',
          end: true,
          body: {
            reason: 'worker_unparseable',
            summary: text.slice(0, 500),
            raw: true,
          },
        };
      }
      return {
        kind: parsed.kind,
        end: true,
        body: { summary: parsed.summary },
      };
    } catch (error: unknown) {
      this.logger.warn(
        `LLM worker failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        kind: 'failed',
        end: true,
        body: {
          reason: 'worker_llm_error',
          summary:
            error instanceof Error ? error.message.slice(0, 200) : 'llm_error',
        },
      };
    }
  }

  private async onlineRunnerNote(userId: string): Promise<string> {
    const online = (await this.sticky?.listOnlineForUser(userId)) ?? [];
    if (online.length === 0) {
      return 'No online lucent-runner for this user.';
    }
    const summary = online
      .map(
        (row) =>
          `${row.deviceId.slice(0, 8)} tier=${row.permissionTier} caps=${String(row.approvedCapabilities.length)} memory=${row.memoryMode}`,
      )
      .join('; ');
    return `Online lucent-runners (context only): ${summary}.`;
  }
}

function messageText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (
          typeof part === 'object' &&
          part != null &&
          'text' in part &&
          typeof (part as { text: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function parseWorkerJson(
  text: string,
): { kind: 'ready' | 'failed' | 'blocked'; summary: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    const raw: unknown = JSON.parse(text.slice(start, end + 1));
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    const record = raw as Record<string, unknown>;
    const kind = record['kind'];
    const summary = record['summary'];
    if (
      (kind === 'ready' || kind === 'failed' || kind === 'blocked') &&
      typeof summary === 'string'
    ) {
      return { kind, summary };
    }
    return null;
    // eslint-disable-next-line error-handling/no-silent-catch -- malformed model output returns null so the caller falls back to raw summary
  } catch {
    return null;
  }
}
