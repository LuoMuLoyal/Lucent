import { Test, type TestingModule } from '@nestjs/testing';
import { EventKind, EventStatus } from '../../common/contracts/prisma.js';
import type { EventReviewDataDto } from './adapters/http/dto/response.js';
import { EventReviewService } from './application/read_models/review.js';
import { ReviewsController } from './adapters/http/reviews.controller.js';

describe('ReviewsController', () => {
  let controller: ReviewsController;
  let eventReviewService: vi.Mocked<EventReviewService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReviewsController],
      providers: [
        {
          provide: EventReviewService,
          useValue: {
            buildCurrent: vi.fn(),
            list: vi.fn(),
            buildForEvent: vi.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(ReviewsController);
    eventReviewService = module.get(EventReviewService);
  });

  it('returns the current event review resource', async () => {
    const review = makeReview();
    eventReviewService.buildCurrent.mockResolvedValue(review);

    expect(
      await controller.getCurrentReview({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).toEqual(review);
    expect(eventReviewService.buildCurrent).toHaveBeenCalledWith('u1');
  });

  it('returns null when no event review exists', async () => {
    eventReviewService.buildCurrent.mockResolvedValue(null);

    expect(
      await controller.getCurrentReview({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).toBeNull();
  });

  it('returns the review list resource and forwards status and cursor', async () => {
    const listData = {
      items: [makeReview().event],
      total: 1,
      nextCursor: null,
    };
    eventReviewService.list.mockResolvedValue(listData);
    const query = {
      status: EventStatus.ended,
      cursor: '2026-08-05T08:00:00.000Z|evt-1',
      limit: 20,
    };

    expect(
      await controller.listReviews(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        query,
      ),
    ).toEqual(listData);
    expect(eventReviewService.list).toHaveBeenCalledWith('u1', query);
  });

  it('returns the event review resource for the event id', async () => {
    const review = makeReview();
    eventReviewService.buildForEvent.mockResolvedValue(review);

    expect(
      await controller.getEventReview(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'evt-1',
      ),
    ).toEqual(review);
    expect(eventReviewService.buildForEvent).toHaveBeenCalledWith(
      'u1',
      'evt-1',
    );
  });
});

function makeReview(
  overrides: Partial<EventReviewDataDto> = {},
): EventReviewDataDto {
  return {
    event: {
      id: 'evt-1',
      kind: EventKind.symptom,
      title: '头痛观察',
      status: EventStatus.active,
      startedAt: '2026-08-01T08:00:00.000Z',
      endedAt: null,
      outcome: null,
      currentMedicineIds: ['med-1'],
    },
    sections: {
      whatHappened: {
        state: 'available',
        facts: {
          code: 'health_event',
          arguments: {
            kind: EventKind.symptom,
            title: '头痛观察',
            startedAt: '2026-08-01T08:00:00.000Z',
            endedAt: null,
            medicineIds: ['med-1'],
            symptomRecordCount: 1,
            checkInCount: 2,
          },
        },
      },
      keyChanges: { state: 'unknown', reasonCode: 'no_observations' },
      completedActions: {
        state: 'unknown',
        reasonCode: 'no_completed_actions',
      },
      nextStep: {
        state: 'available',
        facts: {
          code: 'active_check_in',
          arguments: { hasTodayCheckIn: false },
        },
      },
    },
    coverage: {
      checkIns: {
        state: 'observed',
        coverage: 'partial',
        sources: ['manual'],
        observedCount: 2,
        expectedCount: null,
        firstCheckInDate: '2026-08-10',
        lastCheckInDate: '2026-08-11',
        todayCheckIn: null,
        windowStart: '2026-08-01T08:00:00.000Z',
        windowEnd: '2026-08-13T12:00:00.000Z',
      },
      records: {
        state: 'unknown',
        coverage: 'none',
        sources: [],
        observedCount: 0,
        expectedCount: null,
        windowStart: '2026-08-01T08:00:00.000Z',
        windowEnd: '2026-08-13T12:00:00.000Z',
      },
      doseLogs: {
        state: 'unknown',
        coverage: 'none',
        sources: [],
        observedCount: 0,
        expectedCount: null,
        windowStart: '2026-08-01T08:00:00.000Z',
        windowEnd: '2026-08-13T12:00:00.000Z',
      },
    },
    sourceTimestamps: {
      checkIns: '2026-08-11',
      records: null,
      doseLogs: null,
    },
    availableActions: ['check_in', 'end_event'],
    generatedAt: '2026-08-13T12:00:00.000Z',
    ...overrides,
  };
}
