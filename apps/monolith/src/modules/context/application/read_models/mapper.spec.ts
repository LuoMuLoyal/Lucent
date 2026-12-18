import { Test } from '@nestjs/testing';
import { UserContextMapper } from '../read_models/mapper.js';

describe('UserContextMapper', () => {
  let service: UserContextMapper;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [UserContextMapper],
    }).compile();
    service = module.get(UserContextMapper);
  });

  it('maps a complete record', () => {
    const result = service.toResponse({
      id: 'u1',
      profile: {
        birthDate: new Date('1995-06-15'),
        sexAtBirth: 'female' as any,
        heightCm: 165,
        activityLevel: 'moderatelyActive' as any,
        locale: 'zh-CN',
        timezone: 'Asia/Shanghai',
        unitSystem: 'metric' as any,
        onboardingCompletedAt: new Date('2026-01-01'),
        extras: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        userId: 'u1',
      },
      allergies: [
        {
          id: 'a1',
          userId: 'u1',
          kind: 'drug' as any,
          label: '青霉素',
          reaction: '皮疹',
          severity: 'moderate' as any,
          isActive: true,
          note: null,
          recordedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      conditions: [],
      currentMedicines: [],
    } as any);
    expect(result.summary.age).toBeGreaterThan(0);
    expect(result.allergies).toHaveLength(1);
  });

  it('handles null profile', () => {
    const result = service.toResponse({
      id: 'u1',
      profile: null,
      allergies: [],
      conditions: [],
      currentMedicines: [],
    } as any);
    expect(result.profile.birthDate).toBeNull();
  });

  it('splits loaded medicine rows into active and archived lists', () => {
    const base = {
      userId: 'u1',
      source: 'manual' as any,
      sourceRefId: null,
      strengthText: null,
      doseText: null,
      route: null,
      startedAt: new Date('2026-01-01T00:00:00.000Z'),
      note: null,
      sourcePayload: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    };
    const result = service.toResponse({
      id: 'u1',
      profile: null,
      allergies: [],
      conditions: [],
      currentMedicines: [
        {
          ...base,
          id: 'active-1',
          displayName: 'Aspirin',
          isCurrent: true,
          endedAt: null,
        },
        {
          ...base,
          id: 'archived-1',
          displayName: 'Amoxicillin',
          isCurrent: false,
          endedAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ],
    } as any);

    expect(result.summary.currentMedicineCount).toBe(1);
    expect(result.currentMedicines.map((m) => m.id)).toEqual(['active-1']);
    expect(result.archivedMedicines.map((m) => m.id)).toEqual(['archived-1']);
    expect(result.archivedMedicines[0]?.endedAt).toBe('2026-01-01');
  });
});
