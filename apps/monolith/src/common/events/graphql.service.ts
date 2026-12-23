/**
 * In-process event streams for GraphQL subscriptions.
 *
 * The GraphQL module is an adapter; business modules publish the facts they
 * already own here instead of importing GraphQL. Subscriptions filter by user
 * id so one tenant never observes another tenant's stream.
 */
import { Injectable } from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';

export interface NotificationCreatedEvent {
  userId: string;
  notification: object;
}

export interface ReminderDeliveryUpdatedEvent {
  userId: string;
  delivery: object;
}

@Injectable()
export class GraphqlEvents {
  private readonly notificationCreated$ =
    new Subject<NotificationCreatedEvent>();
  private readonly reminderDeliveryUpdated$ =
    new Subject<ReminderDeliveryUpdatedEvent>();

  publishNotificationCreated(userId: string, notification: object): void {
    this.notificationCreated$.next({ userId, notification });
  }

  publishReminderDeliveryUpdated(userId: string, delivery: object): void {
    this.reminderDeliveryUpdated$.next({ userId, delivery });
  }

  watchNotificationCreated(userId: string): Observable<object> {
    return this.notificationCreated$.pipe(
      filter((event) => event.userId === userId),
      map((event) => event.notification),
    );
  }

  watchReminderDeliveryUpdated(userId: string): Observable<object> {
    return this.reminderDeliveryUpdated$.pipe(
      filter((event) => event.userId === userId),
      map((event) => event.delivery),
    );
  }
}
