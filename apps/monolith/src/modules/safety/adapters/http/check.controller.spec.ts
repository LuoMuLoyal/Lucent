import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { I18nService } from 'nestjs-i18n';
import { CheckController } from './check.controller.js';
import { MedicineRiskCheckService } from '../../application/use_cases/check-risk.js';
import { runRiskCheckSchema } from './dto/risk-check.js';
import {
  okAsync,
  DomainFailureException,
} from '../../../../common/result/index.js';

describe('CheckController', () => {
  let controller: CheckController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CheckController],
      providers: [
        {
          provide: MedicineRiskCheckService,
          useValue: {
            getRecords: vi.fn(),
            runStaticCheck: vi.fn(),
            runLlmCheck: vi.fn(),
          },
        },
        {
          provide: I18nService,
          useValue: {
            t: vi.fn((key: string) => key),
          },
        },
      ],
    }).compile();

    controller = module.get(CheckController);
  });

  const riskCheckService = () =>
    (
      controller as unknown as {
        riskCheckService: {
          getRecords: ReturnType<typeof vi.fn>;
          runStaticCheck: ReturnType<typeof vi.fn>;
          runLlmCheck: ReturnType<typeof vi.fn>;
        };
      }
    ).riskCheckService;

  it('GET /safety returns records from the service', async () => {
    const records = { static: null, llm: null };
    riskCheckService().getRecords.mockResolvedValue(records);

    const result = await controller.getRiskCheck({ sub: 'u1' } as never);

    expect(riskCheckService().getRecords).toHaveBeenCalledWith('u1');
    expect(result).toEqual(records);
  });

  it('POST /safety dispatches static vs llm by body type', async () => {
    const svc = riskCheckService();
    svc.runStaticCheck.mockReturnValue(okAsync({ checkType: 'static' }));
    svc.runLlmCheck.mockReturnValue(okAsync({ checkType: 'llm' }));

    await controller.runRiskCheck(
      { sub: 'u1' } as never,
      {
        type: 'static',
      } as never,
    );
    await controller.runRiskCheck(
      { sub: 'u1' } as never,
      {
        type: 'llm',
      } as never,
    );

    expect(svc.runStaticCheck).toHaveBeenCalledWith('u1', undefined);
    expect(svc.runLlmCheck).toHaveBeenCalledWith('u1');
    expect(svc.runStaticCheck).toHaveBeenCalledTimes(1);
    expect(svc.runLlmCheck).toHaveBeenCalledTimes(1);
  });

  it('POST /safety rejects a candidate pre-check with llm type (400)', async () => {
    await expect(
      controller.runRiskCheck(
        { sub: 'u1' } as never,
        {
          type: 'llm',
          candidate: { source: 'cn', id: 'cn-1' },
        } as never,
      ),
    ).rejects.toThrow(DomainFailureException);

    const svc = riskCheckService();
    expect(svc.runLlmCheck).not.toHaveBeenCalled();
    expect(svc.runStaticCheck).not.toHaveBeenCalled();
  });

  it('POST /safety forwards the candidate to runStaticCheck', async () => {
    const candidate = { source: 'cn' as const, id: 'cn-1' };
    const svc = riskCheckService();
    svc.runStaticCheck.mockReturnValue(okAsync({ checkType: 'static' }));

    await controller.runRiskCheck(
      { sub: 'u1' } as never,
      { type: 'static', candidate } as never,
    );

    expect(svc.runStaticCheck).toHaveBeenCalledWith('u1', candidate);
  });

  it('POST /safety rejects a candidate missing source or id via schema validation (400)', () => {
    for (const candidate of [{ id: 'cn-1' }, { source: 'cn' }]) {
      const parsed = runRiskCheckSchema.safeParse({
        type: 'static',
        candidate,
      });
      expect(parsed.success).toBe(false);
    }
  });

  it('POST /safety accepts a full candidate and rejects unknown body keys', () => {
    expect(
      runRiskCheckSchema.safeParse({
        type: 'static',
        candidate: { source: 'cn', id: 'cn-1' },
      }).success,
    ).toBe(true);

    expect(
      runRiskCheckSchema.safeParse({
        type: 'static',
        candidate: { source: 'cn', id: 'cn-1', extra: 1 },
      }).success,
    ).toBe(false);

    expect(
      runRiskCheckSchema.safeParse({ type: 'static', extra: 1 }).success,
    ).toBe(false);
  });
});
