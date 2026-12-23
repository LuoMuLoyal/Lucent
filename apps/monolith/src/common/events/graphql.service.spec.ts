import { GraphqlEvents } from './graphql.service.js';

describe('GraphqlEvents', () => {
  it('filters notification streams by user id', () => {
    const events = new GraphqlEvents();
    const received: unknown[] = [];
    const subscription = events
      .watchNotificationCreated('user-1')
      .subscribe((value) => received.push(value));

    events.publishNotificationCreated('user-2', { id: 'other' });
    events.publishNotificationCreated('user-1', { id: 'mine' });
    subscription.unsubscribe();

    expect(received).toEqual([{ id: 'mine' }]);
  });

  it('filters reminder delivery streams by user id', () => {
    const events = new GraphqlEvents();
    const received: unknown[] = [];
    const subscription = events
      .watchReminderDeliveryUpdated('user-1')
      .subscribe((value) => received.push(value));

    events.publishReminderDeliveryUpdated('user-1', { id: 'delivery-1' });
    events.publishReminderDeliveryUpdated('user-2', { id: 'delivery-2' });
    subscription.unsubscribe();

    expect(received).toEqual([{ id: 'delivery-1' }]);
  });
});
