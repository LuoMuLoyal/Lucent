import { describe, expect, it, vi } from 'vitest';

import {
  createDomainFailure,
  errAsync,
  okAsync,
} from '../../../../common/result/index.js';
import type { INotificationSender } from '../../../notifications/index.js';
import { NotificationTicketOutbox } from './notification-outbox.js';

describe('NotificationTicketOutbox', () => {
  it('publishes an in-app notification for a ready report', async () => {
    const createOrReplaceScoped = vi
      .fn()
      .mockReturnValue(okAsync({ id: 'n1' }));
    const notifications = {
      createOrReplaceScoped,
    } as unknown as INotificationSender;
    const outbox = new NotificationTicketOutbox(notifications);

    await outbox.publish({
      userId: 'user-1',
      ticketId: 'ticket-1',
      assignmentId: 'asg-1',
      kind: 'ready',
      body: { stub: true },
    });

    expect(createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        type: 'ai_proactive_suggestion',
        action: 'assistant',
      }),
      expect.objectContaining({ source: 'agent_ticket' }),
    );
  });

  it('uses the worker summary as notification content', async () => {
    const createOrReplaceScoped = vi
      .fn()
      .mockReturnValue(okAsync({ id: 'n1' }));
    const notifications = {
      createOrReplaceScoped,
    } as unknown as INotificationSender;
    const outbox = new NotificationTicketOutbox(notifications);

    await outbox.publish({
      userId: 'user-1',
      ticketId: 'ticket-1',
      assignmentId: 'asg-1',
      kind: 'ready',
      body: { summary: '今天用药记录已整理。' },
    });

    expect(createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ content: '今天用药记录已整理。' }),
      expect.anything(),
    );
  });

  it('maps internal blocked reasons to user-facing copy', async () => {
    const createOrReplaceScoped = vi
      .fn()
      .mockReturnValue(okAsync({ id: 'n1' }));
    const notifications = {
      createOrReplaceScoped,
    } as unknown as INotificationSender;
    const outbox = new NotificationTicketOutbox(notifications);

    await outbox.publish({
      userId: 'user-1',
      ticketId: 'ticket-1',
      assignmentId: 'asg-1',
      kind: 'blocked',
      body: { reason: 'assignment_stale' },
    });

    expect(createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        content: '这次跟进超时了，已暂停。你可以在助手里继续问我。',
      }),
      expect.anything(),
    );
  });

  it('logs and swallows DomainFailure from notifications', async () => {
    const notifications = {
      createOrReplaceScoped: vi.fn().mockReturnValue(
        errAsync(
          createDomainFailure({
            kind: 'internal',
            code: 'INTERNAL_ERROR',
          }),
        ),
      ),
    } as unknown as INotificationSender;
    const outbox = new NotificationTicketOutbox(notifications);

    await expect(
      outbox.publish({
        userId: 'user-1',
        ticketId: 'ticket-1',
        assignmentId: 'asg-1',
        kind: 'failed',
        body: { reason: 'x' },
      }),
    ).resolves.toBeUndefined();
  });
});
