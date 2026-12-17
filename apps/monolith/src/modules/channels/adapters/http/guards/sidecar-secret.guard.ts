import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { safeCompare } from '../../../../../common/index.js';
import { EnvKey } from '../../../../../config/env/env-keys.enum.js';

/**
 * Guards channel sidecar internal endpoints with a shared secret header.
 *
 * Client must send `x-channel-sidecar-secret` matching CHANNEL_SIDECAR_SECRET.
 */
@Injectable()
export class ChannelSidecarSecretGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.configService.get<string>(
      EnvKey.CHANNEL_SIDECAR_SECRET,
    );
    if (expected == null || expected.length === 0) {
      throw new ForbiddenException('Channel sidecar secret is not configured');
    }

    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
    }>();
    const provided = request.headers['x-channel-sidecar-secret'];

    if (typeof provided !== 'string' || provided.length === 0) {
      throw new ForbiddenException('Invalid channel sidecar secret');
    }

    if (!safeCompare(provided, expected)) {
      throw new ForbiddenException('Invalid channel sidecar secret');
    }

    return true;
  }
}
