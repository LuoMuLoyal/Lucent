import { Test, type TestingModule } from '@nestjs/testing';
import {
  EventKind,
  EventOutcome,
  EventStatus,
} from '../../../../common/contracts/prisma.js';
import { okAsync, errAsync } from '../../../../common/result/index.js';
import type { DomainFailure } from '../../../../common/result/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { EventsController } from './events.controller.js';
import { createEventSchema } from './dto/create-event.js';
import type { CreateEventDto } from './dto/create-event.js';
import { endEventSchema } from './dto/end-event.js';
import type { EndEventDto } from './dto/end-event.js';
import {
  eventDateSchema,
  eventListQuerySchema,
} from './dto/event-list-query.js';
import { upsertEventCheckInSchema } from './dto/upsert-check-in.js';
import type { UpsertEventCheckInDto } from './dto/upsert-check-in.js';
import { CheckInsService } from '../../application/use_cases/check-ins.js';
import { EventsService } from '../../application/use_cases/events.js';

const user: UserPayload = {
  sub: 'user-1',
  email: 'user@example.com',
  status: 'active',
};

const eventView = {
  id: 'event-1',
  kind: EventKind.symptom,
  title: 'Headache',
  status: EventStatus.active,
  startedAt: '2026-08-09T00:00:00.000Z',
  endedAt: null,
  outcome: null,
  reasonRecordId: 'record-1',
  currentMedicineIds: ['medicine-1'],
  checkIn: null,
  coverage: {
    checkInCount: 0,
    firstCheckInDate: null,
    lastCheckInDate: null,
  },
};

const notFoundFailure: DomainFailure = {
  _tag: 'DomainFailure',
  kind: 'not_found',
  code: 'RESOURCE_NOT_FOUND',
};
const forbiddenFailure: DomainFailure = {
  _tag: 'DomainFailure',
  kind: 'authorization',
  code: 'FORBIDDEN',
};
const conflictFailure: DomainFailure = {
  _tag: 'DomainFailure',
  kind: 'conflict',
  code: 'RECORD_ALREADY_EXISTS',
};

describe('EventsController', () => {
  let controller: EventsController;
  let eventsService: vi.Mocked<EventsService>;
  let checkInsService: vi.Mocked<CheckInsService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventsController],
      providers: [
        {
          provide: EventsService,
          useValue: {
            create: vi.fn().mockReturnValue(okAsync(eventView)),
            findActiveView: vi.fn(),
            listViews: vi.fn(),
            findByIdView: vi.fn().mockReturnValue(okAsync(eventView)),
            end: vi.fn().mockReturnValue(okAsync(eventView)),
          },
        },
        {
          provide: CheckInsService,
          useValue: {
            upsertForDate: vi.fn().mockReturnValue(okAsync(eventView)),
          },
        },
      ],
    }).compile();

    controller = module.get(EventsController);
    eventsService = module.get(EventsService);
    checkInsService = module.get(CheckInsService);
  });

  it('creates an event for the authenticated user and returns a resource', async () => {
    const dto = {
      title: 'Headache',
      reasonRecordId: 'record-1',
      currentMedicineIds: ['medicine-1'],
    } as CreateEventDto;
    eventsService.create.mockReturnValue(okAsync(eventView as never));

    const result = await controller.create(user, dto);

    expect(eventsService.create).toHaveBeenCalledWith(user.sub, dto);
    expect(result).toEqual(eventView);
  });

  it('throws DomainFailureException with RECORD_ALREADY_EXISTS when an active event exists', async () => {
    eventsService.create.mockReturnValue(errAsync(conflictFailure));

    await expect(
      controller.create(user, { title: 'X' } as never),
    ).rejects.toMatchObject({
      failure: { kind: 'conflict', code: 'RECORD_ALREADY_EXISTS' },
    });
  });

  it('lists the active event with an optional requested date', async () => {
    eventsService.findActiveView.mockResolvedValue(eventView as never);

    const result = await controller.active(user, { date: '2026-08-08' });

    expect(eventsService.findActiveView).toHaveBeenCalledWith(
      user.sub,
      '2026-08-08',
    );
    expect(result).toEqual(eventView);
  });

  it('lists the authenticated user events and forwards the requested date', async () => {
    eventsService.listViews.mockResolvedValue({
      items: [eventView],
      total: 1,
    } as never);

    const result = await controller.list(user, { date: '2026-08-08' });

    expect(eventsService.listViews).toHaveBeenCalledWith(
      user.sub,
      '2026-08-08',
    );
    expect(result).toEqual({ items: [eventView], total: 1 });
  });

  it('gets detail by user-scoped id and forwards the requested date', async () => {
    eventsService.findByIdView.mockReturnValue(okAsync(eventView as never));

    const result = await controller.get(user, 'event-1', {
      date: '2026-08-08',
    });

    expect(eventsService.findByIdView).toHaveBeenCalledWith(
      user.sub,
      'event-1',
      '2026-08-08',
    );
    expect(result).toEqual(eventView);
  });

  it('folds a foreign event into DomainFailureException with FORBIDDEN', async () => {
    eventsService.findByIdView.mockReturnValue(errAsync(forbiddenFailure));

    await expect(
      controller.get(user, 'event-owned-by-someone-else', {}),
    ).rejects.toMatchObject({
      failure: { kind: 'authorization', code: 'FORBIDDEN' },
    });
    expect(eventsService.findByIdView).toHaveBeenCalledWith(
      user.sub,
      'event-owned-by-someone-else',
      undefined,
    );
  });

  it('folds a missing event into DomainFailureException with RESOURCE_NOT_FOUND', async () => {
    eventsService.findByIdView.mockReturnValue(errAsync(notFoundFailure));

    await expect(
      controller.get(user, 'missing-event', {}),
    ).rejects.toMatchObject({
      failure: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
    });
  });

  it('uses the path date for a check-in instead of resolving a server date', async () => {
    const dto = {
      outcome: EventOutcome.improved,
    } as UpsertEventCheckInDto;
    checkInsService.upsertForDate.mockReturnValue(
      okAsync({
        id: 'check-in-1',
        eventId: 'event-1',
        date: '2026-08-08',
        outcome: EventOutcome.improved,
      } as never),
    );
    eventsService.findByIdView.mockReturnValue(
      okAsync({
        ...eventView,
        checkIn: {
          id: 'check-in-1',
          eventId: 'event-1',
          date: '2026-08-08',
          outcome: EventOutcome.improved,
          createdAt: '2026-08-08T08:00:00.000Z',
          updatedAt: '2026-08-08T08:00:00.000Z',
        },
        coverage: {
          checkInCount: 1,
          firstCheckInDate: '2026-08-08',
          lastCheckInDate: '2026-08-08',
        },
      } as never),
    );

    const result = await controller.upsertCheckIn(
      user,
      'event-1',
      '2026-08-08',
      dto,
    );

    expect(checkInsService.upsertForDate).toHaveBeenCalledWith(
      user.sub,
      'event-1',
      '2026-08-08',
      dto,
    );
    expect(eventsService.findByIdView).toHaveBeenCalledWith(
      user.sub,
      'event-1',
      '2026-08-08',
    );
    expect(result).toMatchObject({
      checkIn: { date: '2026-08-08', outcome: EventOutcome.improved },
      coverage: {
        checkInCount: 1,
        firstCheckInDate: '2026-08-08',
        lastCheckInDate: '2026-08-08',
      },
    });
  });

  it('folds an inactive-event check-in into DomainFailureException with VALIDATION_FAILED', async () => {
    const dto = {
      outcome: EventOutcome.improved,
    } as UpsertEventCheckInDto;
    const validationFailure: DomainFailure = {
      _tag: 'DomainFailure',
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    };
    checkInsService.upsertForDate.mockReturnValue(errAsync(validationFailure));

    await expect(
      controller.upsertCheckIn(user, 'event-1', '2026-08-08', dto),
    ).rejects.toMatchObject({
      failure: { kind: 'validation', code: 'VALIDATION_FAILED' },
    });
    expect(eventsService.findByIdView).not.toHaveBeenCalled();
  });

  it('folds a duplicate check-in race into DomainFailureException with RESOURCE_CONFLICT', async () => {
    const dto = {
      outcome: EventOutcome.improved,
    } as UpsertEventCheckInDto;
    const conflictFailure: DomainFailure = {
      _tag: 'DomainFailure',
      kind: 'conflict',
      code: 'RESOURCE_CONFLICT',
    };
    checkInsService.upsertForDate.mockReturnValue(errAsync(conflictFailure));

    await expect(
      controller.upsertCheckIn(user, 'event-1', '2026-08-08', dto),
    ).rejects.toMatchObject({
      failure: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
    });
    expect(eventsService.findByIdView).not.toHaveBeenCalled();
  });

  it('ends an event with the explicit outcome for the authenticated user', async () => {
    const dto = { outcome: EventOutcome.worsened } as EndEventDto;
    eventsService.end.mockReturnValue(
      okAsync({
        ...eventView,
        status: EventStatus.ended,
        outcome: EventOutcome.worsened,
      } as never),
    );
    eventsService.findByIdView.mockReturnValue(
      okAsync({
        ...eventView,
        status: EventStatus.ended,
        endedAt: '2026-08-09T12:00:00.000Z',
        outcome: EventOutcome.worsened,
        checkIn: {
          id: 'check-in-1',
          eventId: 'event-1',
          date: '2026-08-08',
          outcome: EventOutcome.improved,
          createdAt: '2026-08-08T08:00:00.000Z',
          updatedAt: '2026-08-08T08:00:00.000Z',
        },
        coverage: {
          checkInCount: 1,
          firstCheckInDate: '2026-08-08',
          lastCheckInDate: '2026-08-08',
        },
      } as never),
    );

    const result = await controller.end(user, 'event-1', dto);

    expect(eventsService.end).toHaveBeenCalledWith(user.sub, 'event-1', dto);
    expect(eventsService.findByIdView).toHaveBeenCalledWith(
      user.sub,
      'event-1',
    );
    expect(result).toMatchObject({
      status: EventStatus.ended,
      endedAt: '2026-08-09T12:00:00.000Z',
      outcome: EventOutcome.worsened,
      checkIn: { date: '2026-08-08' },
      coverage: {
        checkInCount: 1,
        firstCheckInDate: '2026-08-08',
        lastCheckInDate: '2026-08-08',
      },
    });
  });

  it('folds an already-ended event into DomainFailureException with VALIDATION_FAILED', async () => {
    const dto = { outcome: EventOutcome.worsened } as EndEventDto;
    const validationFailure: DomainFailure = {
      _tag: 'DomainFailure',
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    };
    eventsService.end.mockReturnValue(errAsync(validationFailure));

    await expect(controller.end(user, 'event-1', dto)).rejects.toMatchObject({
      failure: { kind: 'validation', code: 'VALIDATION_FAILED' },
    });
    expect(eventsService.findByIdView).not.toHaveBeenCalled();
  });
});

describe('Health event HTTP DTO validation', () => {
  it('requires a non-empty short title and limits its length', () => {
    expect(createEventSchema.safeParse({ title: ' ' }).success).toBe(false);
    expect(createEventSchema.safeParse({ title: 'x'.repeat(81) }).success).toBe(
      false,
    );
    expect(createEventSchema.safeParse({ title: 'Headache' }).success).toBe(
      true,
    );
  });

  it('accepts only outcome enum values for end and check-in DTOs', () => {
    expect(endEventSchema.safeParse({ outcome: 'other' }).success).toBe(false);
    expect(
      upsertEventCheckInSchema.safeParse({ outcome: 'other' }).success,
    ).toBe(false);
    expect(
      endEventSchema.safeParse({
        outcome: EventOutcome.improved,
      }).success,
    ).toBe(true);
    expect(
      upsertEventCheckInSchema.safeParse({
        outcome: EventOutcome.improved,
      }).success,
    ).toBe(true);
  });

  it('accepts only YYYY-MM-DD dates in list query and path DTO validation', () => {
    expect(eventListQuerySchema.safeParse({ date: '2026-08-08' }).success).toBe(
      true,
    );
    expect(
      eventListQuerySchema.safeParse({
        date: '2026-08-08T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('eventDateSchema (shared by query date and check-in path date) rejects ISO datetime strings', () => {
    expect(eventDateSchema.safeParse('2026-08-08').success).toBe(true);
    expect(eventDateSchema.safeParse('2026-08-08T00:00:00.000Z').success).toBe(
      false,
    );
  });
});
