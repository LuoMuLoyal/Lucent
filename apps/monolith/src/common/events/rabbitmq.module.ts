import { Module } from '@nestjs/common';
import { RabbitMqConnection } from './rabbitmq-connection.service.js';
import { RabbitMqPublisher } from './rabbitmq-publisher.service.js';

/**
 * Cross-service event transport.
 *
 * Deliberately separate from `DomainEventsModule`: that module owns the outbox
 * and in-process fan-out, which must keep working with no broker at all. This
 * module adds the cross-service channel on top and degrades to "disabled" when
 * `RABBITMQ_URL` is absent, so importing it never forces a broker on a
 * developer, a unit test or an e2e run.
 *
 * `DomainEventsModule` imports this module so subscriptions marked
 * `transport: 'amqp'` can publish confirmed events through `DomainEventFanOutService`.
 * Existing queue subscriptions keep their BullMQ path, enabling per-consumer
 * migration and rollback via the subscription table.
 */
@Module({
  providers: [RabbitMqConnection, RabbitMqPublisher],
  exports: [RabbitMqConnection, RabbitMqPublisher],
})
export class RabbitMqModule {}
