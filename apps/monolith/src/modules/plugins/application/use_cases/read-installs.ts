import { Injectable } from '@nestjs/common';

import type { PluginInstallState } from '../../domain/install/install.js';
import { InstallRepository } from '../../domain/install/installs.js';

@Injectable()
export class ReadInstalls {
  constructor(private readonly installs: InstallRepository) {}

  list(userId: string): Promise<PluginInstallState[]> {
    return this.installs.findByUser(userId);
  }
}
