import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { AuditLogService } from '../../../audit-log/index.js';
import type { UserPayload } from '../../../auth/index.js';
import {
  createDomainFailure,
  errAsync,
  okAsync,
} from '../../../../common/result/index.js';
import { PortabilityService } from '../../application/services/portability.service.js';
import { PortabilityController } from './portability.controller.js';

describe('PortabilityController', () => {
  const user: UserPayload = {
    sub: 'user-1',
    email: 'u1@example.test',
    status: 'active',
  };
  const request = {
    headers: {},
    raw: { socket: { remoteAddress: '127.0.0.1' } },
  } as never;
  const payload = { schemaVersion: 1 } as never;

  async function setup() {
    const service = {
      export: vi.fn().mockReturnValue(okAsync(payload)),
    };
    const audit = { logFireAndForget: vi.fn() };
    const module = await Test.createTestingModule({
      controllers: [PortabilityController],
      providers: [
        { provide: PortabilityService, useValue: service },
        { provide: AuditLogService, useValue: audit },
      ],
    }).compile();
    const controller = module.get(PortabilityController);
    return { controller, service, audit };
  }

  it('exports the current user and records an audit entry', async () => {
    const { controller, service, audit } = await setup();
    const result = await controller.export(user, request);
    expect(service.export).toHaveBeenCalledWith('user-1');
    expect(result).toBe(payload);
    expect(audit.logFireAndForget).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        action: 'data_portability.export',
        resourceType: 'data_export',
        resourceId: 'user-1',
      }),
    );
  });

  it('does not log when the service fails', async () => {
    const service = {
      export: vi.fn().mockReturnValue(
        errAsync(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
          }),
        ),
      ),
    };
    const audit = { logFireAndForget: vi.fn() };
    const controller = new PortabilityController(
      service as unknown as PortabilityService,
      audit as unknown as AuditLogService,
    );
    await expect(controller.export(user, request)).rejects.toBeDefined();
    expect(audit.logFireAndForget).not.toHaveBeenCalled();
  });
});
