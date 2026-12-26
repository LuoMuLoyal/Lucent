import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';

import * as argon2 from 'argon2';
import { PrismaService } from '../../../../prisma/index.js';
import { TestingService } from './record-lane.js';
import { ARGON2_OPTIONS } from '../../../auth/index.js';

vi.mock('argon2', () => ({
  argon2id: 2,
  hash: vi.fn(),
}));

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    upsert: vi.fn(),
    deleteAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  return collection;
}

describe('TestingService', () => {
  let service: TestingService;
  let collections: {
    User: ReturnType<typeof buildCollection>;
    UserProfile: ReturnType<typeof buildCollection>;
    Account: ReturnType<typeof buildCollection>;
    UserSetting: ReturnType<typeof buildCollection>;
    UserRecord: ReturnType<typeof buildCollection>;
    UserRecordAttachment: ReturnType<typeof buildCollection>;
    UserSession: ReturnType<typeof buildCollection>;
  };
  let cache: { del: vi.Mock };

  beforeEach(async () => {
    cache = {
      del: vi.fn(),
    };
    collections = {
      User: buildCollection(),
      UserProfile: buildCollection(),
      Account: buildCollection(),
      UserSetting: buildCollection(),
      UserRecord: buildCollection(),
      UserRecordAttachment: buildCollection(),
      UserSession: buildCollection(),
    };
    const prisma = {
      db: {
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({ orm: { public: collections } }),
        ),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TestingService,
        {
          provide: CACHE_MANAGER,
          useValue: cache,
        },
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get(TestingService);
    (argon2.hash as vi.Mock).mockResolvedValue('$argon2id$e2e');
  });

  function expectOccurredAtFilter(date: string): void {
    const filter = collections.UserRecord.where.mock.calls.find(
      (call) => typeof call[0] === 'function',
    )?.[0] as ((row: unknown) => unknown) | undefined;
    expect(filter).toBeDefined();
    const eq = vi.fn(() => 'condition');
    filter?.({ occurredAt: { eq } });
    expect(eq).toHaveBeenCalledWith(date);
  }

  it('should create a dedicated record-lane user when none exists', async () => {
    collections.User.first.mockResolvedValue(null);
    collections.User.create.mockResolvedValue({
      id: 'user-1',
      nickname: 'Record Lane User',
    });
    collections.UserRecord.all.mockResolvedValue([]);

    const result = await service.prepareFullstackRecordLane({
      email: 'RecordLane@example.com',
      password: 'RecordLane123',
      date: '2026-06-12',
      nickname: 'Record Lane User',
    });

    expect(argon2.hash).toHaveBeenCalledWith('RecordLane123', ARGON2_OPTIONS);
    expect(collections.User.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'recordlane@example.com',
        nickname: 'Record Lane User',
      }),
    );
    expect(collections.UserProfile.create).toHaveBeenCalledWith({
      userId: 'user-1',
    });
    expect(collections.Account.upsert).toHaveBeenCalledWith({
      conflictOn: ['providerId', 'accountId'],
      create: expect.objectContaining({
        userId: 'user-1',
        providerId: 'credential',
        issuer: 'local:credential',
        accountId: 'user-1',
        password: '$argon2id$e2e',
      }),
      update: {
        password: '$argon2id$e2e',
      },
    });
    expect(collections.UserSession.where).toHaveBeenCalledWith({
      userId: 'user-1',
    });
    expect(collections.UserSession.deleteAndCount).toHaveBeenCalled();
    expect(collections.UserRecord.where).toHaveBeenCalledWith({
      userId: 'user-1',
    });
    expectOccurredAtFilter('2026-06-12');
    expect(collections.UserSetting.upsert).toHaveBeenCalledTimes(7);
    expect(collections.UserSetting.upsert).toHaveBeenCalledWith({
      conflictOn: ['userId', 'key'],
      create: {
        userId: 'user-1',
        key: 'digestEnabled',
        value: true,
      },
      update: {
        value: true,
      },
    });
    expect(collections.UserSetting.upsert).toHaveBeenCalledWith({
      conflictOn: ['userId', 'key'],
      create: {
        userId: 'user-1',
        key: 'assistantEnabled',
        value: true,
      },
      update: {
        value: true,
      },
    });
    expect(result).toEqual({
      createdUser: true,
      userId: 'user-1',
      email: 'recordlane@example.com',
      nickname: 'Record Lane User',
      date: '2026-06-12',
      clearedRecordCount: 0,
    });
    expect(cache.del).toHaveBeenCalledWith(
      `auth:login-failure:${createHash('sha256').update('recordlane@example.com').digest('hex')}`,
    );
  });

  it('should update an existing user and hard-delete daily records for the target date', async () => {
    collections.User.first.mockResolvedValue({
      id: 'user-1',
      nickname: 'Old Nickname',
    });
    collections.User.updateFirst.mockResolvedValue({
      id: 'user-1',
      nickname: 'Record Lane User',
    });
    collections.UserProfile.first.mockResolvedValue(null);
    collections.UserRecord.all.mockResolvedValue([
      { id: 'record-1' },
      { id: 'record-2' },
    ]);

    const result = await service.prepareFullstackRecordLane({
      email: 'recordlane@example.com',
      password: 'RecordLane123',
      date: '2026-06-12',
      nickname: 'Record Lane User',
    });

    expect(argon2.hash).toHaveBeenCalledWith('RecordLane123', ARGON2_OPTIONS);
    expect(collections.User.where).toHaveBeenCalledWith({ id: 'user-1' });
    expect(collections.User.updateFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        nickname: 'Record Lane User',
      }),
    );
    expect(collections.UserProfile.create).toHaveBeenCalledWith({
      userId: 'user-1',
    });
    expect(collections.Account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        conflictOn: ['providerId', 'accountId'],
        create: expect.objectContaining({
          userId: 'user-1',
          providerId: 'credential',
          issuer: 'local:credential',
          accountId: 'user-1',
          password: '$argon2id$e2e',
        }),
        update: {
          password: '$argon2id$e2e',
        },
      }),
    );
    const attachmentFilter =
      collections.UserRecordAttachment.where.mock.calls.find(
        (call) => typeof call[0] === 'function',
      )?.[0] as ((row: unknown) => unknown) | undefined;
    const attachmentIn = vi.fn(() => 'condition');
    attachmentFilter?.({ recordId: { in: attachmentIn } });
    expect(attachmentIn).toHaveBeenCalledWith(['record-1', 'record-2']);
    expect(collections.UserRecordAttachment.deleteAndCount).toHaveBeenCalled();
    const recordFilter = collections.UserRecord.where.mock.calls
      .filter((call) => typeof call[0] === 'function')
      .at(-1)?.[0] as ((row: unknown) => unknown) | undefined;
    const recordIn = vi.fn(() => 'condition');
    recordFilter?.({ id: { in: recordIn } });
    expect(recordIn).toHaveBeenCalledWith(['record-1', 'record-2']);
    expect(collections.UserRecord.deleteAndCount).toHaveBeenCalled();
    expectOccurredAtFilter('2026-06-12');
    expect(collections.UserSetting.upsert).toHaveBeenCalledTimes(7);
    expect(result.clearedRecordCount).toBe(2);
    expect(result.createdUser).toBe(false);
  });
});
