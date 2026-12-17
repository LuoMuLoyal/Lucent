import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { ChannelBindingsController } from './adapters/http/bindings.controller.js';
import { ChannelDirectoryController } from './adapters/http/directory.controller.js';
import { ChannelInternalController } from './adapters/http/internal.controller.js';
import { ChannelSidecarSecretGuard } from './adapters/http/guards/sidecar-secret.guard.js';
import { BindingRepository } from './domain/bindings.js';
import { ChannelBindings } from './application/use_cases/bindings.js';
import { ChannelTurn } from './application/use_cases/turn.js';
import { ListChannelDirectory } from './application/use_cases/list-directory.js';
import { PrismaBindings } from './infrastructure/persistence/bindings.js';

/**
 * IM channel bindings + sidecar internal APIs.
 *
 * Platform protocol stacks live in `apps/channel` (QwenPaw). This module only
 * owns Lucent user mapping, pairing, and assistant turns.
 */
@Module({
  imports: [AuthModule, AssistantModule],
  controllers: [
    ChannelDirectoryController,
    ChannelBindingsController,
    ChannelInternalController,
  ],
  providers: [
    PrismaBindings,
    { provide: BindingRepository, useExisting: PrismaBindings },
    ListChannelDirectory,
    ChannelBindings,
    ChannelTurn,
    ChannelSidecarSecretGuard,
  ],
  exports: [ChannelBindings, BindingRepository],
})
export class ChannelsModule {}
