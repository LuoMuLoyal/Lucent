import { Test, type TestingModule } from '@nestjs/testing';
import { RecordKind } from '../../../../common/contracts/prisma.js';
import { RecordController } from './record.controller.js';
import { DailyRecordCandidatesService } from '../../application/use_cases/generate-candidates.js';
import { DailyRecordImageUploadService } from './image-upload.service.js';
import { RecordsService } from '../../application/services/records-facade.service.js';
import { SymptomCatalogService } from './symptom-catalog.service.js';
import type { UserPayload } from '../../../auth/index.js';
import { okAsync, errAsync } from '../../../../common/result/index.js';
import type { DomainFailure } from '../../../../common/result/index.js';
import { createDailyRecordSchema } from './dto/create-record.js';
import { generateDailyRecordCandidatesSchema } from './dto/candidates/generate-record-candidates.js';

describe('RecordController', () => {
  let controller: RecordController;
  let recordsService: vi.Mocked<RecordsService>;
  let candidatesService: vi.Mocked<DailyRecordCandidatesService>;
  let imageUploadService: vi.Mocked<DailyRecordImageUploadService>;
  let symptomCatalogService: vi.Mocked<SymptomCatalogService>;

  const mockUser: UserPayload = {
    sub: 'user-1',
    email: 'test@example.com',
    status: 'active',
  };

  const forbiddenFailure: DomainFailure = {
    _tag: 'DomainFailure',
    kind: 'authorization',
    code: 'FORBIDDEN',
  };
  const notFoundFailure: DomainFailure = {
    _tag: 'DomainFailure',
    kind: 'not_found',
    code: 'RESOURCE_NOT_FOUND',
  };

  beforeEach(async () => {
    recordsService = {
      list: vi.fn(),
      summary: vi.fn(),
      trends: vi.fn(),
      get: vi.fn().mockReturnValue(okAsync({ id: 'rec-1' })),
      create: vi.fn().mockReturnValue(okAsync({ id: 'rec-1' })),
      update: vi.fn().mockReturnValue(okAsync({ id: 'rec-1' })),
      delete: vi.fn().mockReturnValue(okAsync(undefined)),
    } as unknown as vi.Mocked<RecordsService>;

    candidatesService = {
      generate: vi.fn(),
    } as unknown as vi.Mocked<DailyRecordCandidatesService>;

    imageUploadService = {
      createPresignedUpload: vi.fn(),
    } as unknown as vi.Mocked<DailyRecordImageUploadService>;

    symptomCatalogService = {
      list: vi.fn().mockReturnValue({ items: [] }),
    } as unknown as vi.Mocked<SymptomCatalogService>;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecordController],
      providers: [
        { provide: RecordsService, useValue: recordsService },
        { provide: DailyRecordCandidatesService, useValue: candidatesService },
        {
          provide: DailyRecordImageUploadService,
          useValue: imageUploadService,
        },
        { provide: SymptomCatalogService, useValue: symptomCatalogService },
      ],
    }).compile();

    controller = module.get(RecordController);
  });

  describe('list', () => {
    it('calls service.list with correct params', async () => {
      const data = { items: [], total: 0, page: 1, pageSize: 50 };
      recordsService.list.mockResolvedValue(data);

      const result = await controller.list(mockUser, {
        date: '2026-07-10',
      });

      expect(recordsService.list).toHaveBeenCalledWith(
        'user-1',
        '2026-07-10',
        undefined,
        1,
        50,
      );
      expect(result).toEqual(data);
    });

    it('passes kind, page, pageSize when provided', async () => {
      recordsService.list.mockResolvedValue({
        items: [],
        total: 0,
        page: 2,
        pageSize: 10,
      } as never);

      await controller.list(mockUser, {
        date: '2026-07-10',
        kind: 'water',
        page: 2,
        pageSize: 10,
      });

      expect(recordsService.list).toHaveBeenCalledWith(
        'user-1',
        '2026-07-10',
        'water',
        2,
        10,
      );
    });
  });

  describe('summary', () => {
    it('calls service.summary with userId and date', async () => {
      const data = { date: '2026-07-10', counts: {} } as never;
      recordsService.summary.mockResolvedValue(data);

      const result = await controller.summary(mockUser, '2026-07-10');

      expect(recordsService.summary).toHaveBeenCalledWith(
        'user-1',
        '2026-07-10',
      );
      expect(result).toEqual(data);
    });
  });

  describe('trends', () => {
    it('calls service.trends with userId, date and period', async () => {
      const data = {
        period: 'week',
        windowStart: '2026-07-01',
        windowEnd: '2026-07-07',
        previousWindowStart: '2026-06-24',
        previousWindowEnd: '2026-06-30',
        aggregates: [],
      } as never;
      recordsService.trends.mockResolvedValue(data);

      const result = await controller.trends(mockUser, {
        date: '2026-07-07',
        period: 'week',
      });

      expect(recordsService.trends).toHaveBeenCalledWith(
        'user-1',
        '2026-07-07',
        'week',
      );
      expect(result).toEqual(data);
    });

    it('passes an omitted period through so the use case defaults it', async () => {
      recordsService.trends.mockResolvedValue({ period: 'week' } as never);

      await controller.trends(mockUser, { date: '2026-07-07' });

      expect(recordsService.trends).toHaveBeenCalledWith(
        'user-1',
        '2026-07-07',
        undefined,
      );
    });
  });

  describe('createImageUpload', () => {
    it('calls imageUploadService.createPresignedUpload', async () => {
      const dto = {
        filename: 'test.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 1024,
      } as never;
      const data = {
        uploadUrl: 'https://cos.example.com',
        objectKey: 'key-1',
      } as never;
      imageUploadService.createPresignedUpload.mockResolvedValue(data);

      const result = await controller.createImageUpload(mockUser, dto);

      expect(imageUploadService.createPresignedUpload).toHaveBeenCalledWith(
        'user-1',
        dto,
      );
      expect(result).toEqual(data);
    });
  });

  describe('generateCandidates', () => {
    it('calls candidatesService.generate with dto and language', async () => {
      const dto = { note: '喝了一杯水', date: '2026-07-10' } as never;
      const data = {
        confirmationHint: 'Did you drink water?',
        items: [],
      } as never;
      candidatesService.generate.mockResolvedValue(data);

      const result = await controller.generateCandidates(
        mockUser,
        dto,
        'zh-CN',
      );

      expect(candidatesService.generate).toHaveBeenCalledWith(
        'user-1',
        dto,
        'zh-CN',
      );
      expect(result).toEqual(data);
    });
  });

  describe('get', () => {
    it('calls service.get with userId and id', async () => {
      const data = { id: 'rec-1', kind: 'water', value: '500' } as never;
      recordsService.get.mockReturnValue(okAsync(data));

      const result = await controller.get(mockUser, 'rec-1');

      expect(recordsService.get).toHaveBeenCalledWith('user-1', 'rec-1');
      expect(result).toEqual(data);
    });

    it('folds a foreign record into DomainFailureException with FORBIDDEN', async () => {
      recordsService.get.mockReturnValue(errAsync(forbiddenFailure));

      await expect(
        controller.get(mockUser, 'rec-foreign'),
      ).rejects.toMatchObject({
        failure: { kind: 'authorization', code: 'FORBIDDEN' },
      });
    });

    it('folds a missing record into DomainFailureException with RESOURCE_NOT_FOUND', async () => {
      recordsService.get.mockReturnValue(errAsync(notFoundFailure));

      await expect(
        controller.get(mockUser, 'rec-missing'),
      ).rejects.toMatchObject({
        failure: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });
  });

  describe('create', () => {
    it('calls service.create with userId and dto', async () => {
      const dto = { kind: 'water', value: '500', unit: 'ml' } as never;
      const data = {
        id: 'rec-1',
        kind: 'water',
        value: '500',
        unit: 'ml',
      } as never;
      recordsService.create.mockReturnValue(okAsync(data));

      const result = await controller.create(mockUser, dto);

      expect(recordsService.create).toHaveBeenCalledWith('user-1', dto);
      expect(result).toEqual(data);
    });

    it('folds a validation failure into DomainFailureException', async () => {
      const dto = { kind: 'sleep', payload: {} } as never;
      const validationFailure: DomainFailure = {
        _tag: 'DomainFailure',
        kind: 'validation',
        code: 'VALIDATION_FAILED',
      };
      recordsService.create.mockReturnValue(errAsync(validationFailure));

      await expect(controller.create(mockUser, dto)).rejects.toMatchObject({
        failure: { kind: 'validation', code: 'VALIDATION_FAILED' },
      });
    });
  });

  describe('update', () => {
    it('calls service.update with userId, id, and dto', async () => {
      const dto = { value: '600' };
      const data = { id: 'rec-1', kind: 'water', value: '600' } as never;
      recordsService.update.mockReturnValue(okAsync(data));

      const result = await controller.update(mockUser, 'rec-1', dto);

      expect(recordsService.update).toHaveBeenCalledWith(
        'user-1',
        'rec-1',
        dto,
      );
      expect(result).toEqual(data);
    });

    it('folds a missing record into DomainFailureException with RESOURCE_NOT_FOUND', async () => {
      recordsService.update.mockReturnValue(errAsync(notFoundFailure));

      await expect(
        controller.update(mockUser, 'rec-missing', {}),
      ).rejects.toMatchObject({
        failure: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });
  });

  describe('delete', () => {
    it('calls service.delete with userId and id and returns no body', async () => {
      await expect(
        controller.delete(mockUser, 'rec-1'),
      ).resolves.toBeUndefined();

      expect(recordsService.delete).toHaveBeenCalledWith('user-1', 'rec-1');
    });

    it('folds a foreign record into DomainFailureException with FORBIDDEN', async () => {
      recordsService.delete.mockReturnValue(errAsync(forbiddenFailure));

      await expect(
        controller.delete(mockUser, 'rec-foreign'),
      ).rejects.toMatchObject({
        failure: { kind: 'authorization', code: 'FORBIDDEN' },
      });
    });
  });
});

describe('Daily record HTTP DTO validation', () => {
  it('accepts YYYY-MM-DD and rejects ISO datetime strings for create occurredAt', () => {
    expect(
      createDailyRecordSchema.safeParse({
        kind: RecordKind.water,
        occurredAt: '2026-09-03',
      }).success,
    ).toBe(true);
    expect(
      createDailyRecordSchema.safeParse({
        kind: RecordKind.water,
        occurredAt: '2026-09-03T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('keeps occurredTime as a separate HH:mm field', () => {
    expect(
      createDailyRecordSchema.safeParse({
        kind: RecordKind.water,
        occurredAt: '2026-09-03',
        occurredTime: '08:30',
      }).success,
    ).toBe(true);
    expect(
      createDailyRecordSchema.safeParse({
        kind: RecordKind.water,
        occurredAt: '2026-09-03',
        occurredTime: '08:30:00',
      }).success,
    ).toBe(false);
  });

  it('accepts YYYY-MM-DD and rejects ISO datetime strings for candidate generation occurredAt', () => {
    expect(
      generateDailyRecordCandidatesSchema.safeParse({
        text: '记录一杯水',
        occurredAt: '2026-09-03',
      }).success,
    ).toBe(true);
    expect(
      generateDailyRecordCandidatesSchema.safeParse({
        text: '记录一杯水',
        occurredAt: '2026-09-03T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});
