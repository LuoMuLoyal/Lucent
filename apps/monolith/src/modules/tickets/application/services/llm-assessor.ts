import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { Injectable, Logger } from '@nestjs/common';

import { LlmRuntimeService } from '../../../../llm-runtime/index.js';
import type {
  AssessorInput,
  AssessorOutcome,
} from '../../domain/policies/assess.js';
import { assessWithRules } from '../../domain/policies/assess.js';
import { WAKE_SLEEP_GUARD } from '../../domain/policies/sleep-guard.js';
import { DispatchAssessor } from '../ports/assessor.js';

/**
 * Eval Assessor: chat model when configured, else rules.
 * Prompt includes sleep/poll guards (prototype constraint).
 */
@Injectable()
export class LlmDispatchAssessor extends DispatchAssessor {
  private readonly logger = new Logger(LlmDispatchAssessor.name);

  constructor(private readonly llm: LlmRuntimeService) {
    super();
  }

  async assess(input: AssessorInput): Promise<AssessorOutcome> {
    if (!this.llm.hasRoleConfig('chat')) {
      return assessWithRules(input);
    }
    try {
      const model = this.llm.requireChatModel('chat', {
        temperature: 0,
        timeout: 20_000,
        maxRetries: 1,
      });
      const response = await model.invoke([
        new SystemMessage(
          [
            WAKE_SLEEP_GUARD,
            'Decide on a batch of wake triggers. Reply ONLY JSON:',
            '{"decision":"accept"|"ignore"|"stop","reason":"short_code"}',
            'accept = start or continue work; ignore = stay silent; stop = end thread interest.',
          ].join(' '),
        ),
        new HumanMessage(
          JSON.stringify({
            via: input.admission.via,
            basis: input.admission.basis,
            payloads: input.payloads,
          }),
        ),
      ]);
      const text = messageText(response.content);
      const parsed = parseAssessJson(text);
      if (parsed != null) {
        return parsed;
      }
      this.logger.warn('LLM assessor returned unparseable output; using rules');
      return assessWithRules(input);
    } catch (error: unknown) {
      this.logger.warn(
        `LLM assessor failed, using rules: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return assessWithRules(input);
    }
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

function parseAssessJson(text: string): AssessorOutcome | null {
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
    const decision = record['decision'];
    const reason = record['reason'];
    if (
      (decision === 'accept' ||
        decision === 'ignore' ||
        decision === 'stop' ||
        decision === 'unavailable') &&
      typeof reason === 'string'
    ) {
      return { decision, reason };
    }
    return null;
    // eslint-disable-next-line error-handling/no-silent-catch -- malformed model output returns null so the caller falls back to rules
  } catch {
    return null;
  }
}
