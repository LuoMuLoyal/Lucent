import { describe, expect, it } from 'vitest';
import { EnvKey } from '../env/env-keys.enum.js';
import { resolveCapabilityDeclarations } from './catalog.js';
import {
  buildCapabilityStatusMessages,
  toolDisabledMessage,
} from './status-messages.js';

describe('buildCapabilityStatusMessages', () => {
  it('marks toggles off as inactive with enable hint', () => {
    const messages = buildCapabilityStatusMessages({
      id: 'mem0',
      kind: 'toggle',
      envKey: EnvKey.MEM0_ENABLED,
      label: 'Mem0 memory',
      declared: false,
      requirementsMet: true,
    });
    expect(messages.status).toBe('inactive');
    expect(messages.userMessage).toMatch(/not enabled/i);
    expect(messages.enableHint).toContain(EnvKey.MEM0_ENABLED);
  });

  it('marks mail=log as degraded', () => {
    const messages = buildCapabilityStatusMessages({
      id: 'mail',
      kind: 'choice',
      envKey: EnvKey.MAIL_DRIVER,
      label: 'Mail driver',
      declared: 'log',
      requirementsMet: true,
    });
    expect(messages.status).toBe('degraded');
    expect(messages.operatorMessage).toMatch(/log-only/i);
    expect(messages.userMessage).toMatch(/does not send real email/i);
  });

  it('marks push=none as inactive', () => {
    const messages = buildCapabilityStatusMessages({
      id: 'push',
      kind: 'choice',
      envKey: EnvKey.PUSH_PROVIDER,
      label: 'Push provider',
      declared: 'none',
      requirementsMet: true,
    });
    expect(messages.status).toBe('inactive');
    expect(messages.enableHint).toMatch(/PUSH_PROVIDER/);
  });

  it('marks vector=none as inactive with user message', () => {
    const messages = buildCapabilityStatusMessages({
      id: 'vector',
      kind: 'choice',
      envKey: EnvKey.VECTOR_PROVIDER,
      label: 'Vector store',
      declared: 'none',
      requirementsMet: true,
    });
    expect(messages.status).toBe('inactive');
    expect(messages.userMessage).toMatch(/passage search/i);
    expect(messages.enableHint).toMatch(/VECTOR_PROVIDER/);
  });

  it('marks blocked when requires unmet', () => {
    const messages = buildCapabilityStatusMessages({
      id: 'otel_exporter',
      kind: 'choice',
      envKey: EnvKey.OTEL_EXPORTER_MODE,
      label: 'OpenTelemetry exporter',
      declared: 'bundled',
      requirementsMet: false,
    });
    expect(messages.status).toBe('blocked');
    expect(messages.operatorMessage).toMatch(/required capabilities/i);
  });
});

describe('resolveCapabilityDeclarations status fields', () => {
  it('attaches status messages on every slot', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.LIGHTRAG_ENABLED]: 'false',
      [EnvKey.MAIL_DRIVER]: 'log',
      [EnvKey.PUSH_PROVIDER]: 'none',
      [EnvKey.AI_PROVIDER]: '',
    });
    for (const slot of declared) {
      expect(slot.status).toMatch(/^(active|inactive|degraded|blocked)$/u);
      expect(slot.operatorMessage.length).toBeGreaterThan(0);
      expect(slot).toHaveProperty('userMessage');
      expect(slot).toHaveProperty('enableHint');
    }
    expect(declared.find((s) => s.id === 'mail')?.status).toBe('degraded');
    expect(declared.find((s) => s.id === 'push')?.status).toBe('inactive');
    expect(declared.find((s) => s.id === 'lightrag')?.status).toBe('inactive');
  });
});

describe('toolDisabledMessage', () => {
  it('returns prose for known reasons and null when enabled', () => {
    expect(toolDisabledMessage(null)).toBeNull();
    expect(toolDisabledMessage('ontology_unavailable')).toMatch(/Semantica/i);
    expect(toolDisabledMessage('hypergraph_unavailable')).toMatch(
      /hypergraph/i,
    );
  });
});
