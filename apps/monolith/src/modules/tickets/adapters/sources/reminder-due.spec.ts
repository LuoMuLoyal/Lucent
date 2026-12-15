import { describe, expect, it, vi } from 'vitest';

import type { TicketPasses } from '../../application/services/passes.js';
import { ReminderDueSource } from './reminder-due.js';

describe('ReminderDueSource', () => {
  it('receives an observation trigger keyed by reminder and scheduledFor', async () => {
    const receive = vi.fn().mockResolvedValue('stored');
    const source = new ReminderDueSource({
      receive,
    } as unknown as TicketPasses);

    const scheduledFor = new Date('2026-12-15T08:00:00.000Z');
    const result = await source.ingest({
      userId: 'u1',
      reminderId: 'r1',
      scheduledFor,
      localHour: 16,
      label: '晚间药',
    });

    expect(result).toBe('stored');
    expect(receive).toHaveBeenCalledWith({
      userId: 'u1',
      source: 'reminder',
      sourceEventId: 'due:r1:2026-12-15T08:00:00.000Z',
      threadKey: 'reminder:r1',
      payload: {
        kind: 'observation',
        reminderId: 'r1',
        scheduledFor: '2026-12-15T08:00:00.000Z',
        localHour: 16,
        label: '晚间药',
      },
    });
  });
});
