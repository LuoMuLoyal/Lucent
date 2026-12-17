import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { ChannelBindingsController } from './adapters/http/bindings.controller.js';
import { ChannelBotsController } from './adapters/http/bots.controller.js';
import { ChannelDirectoryController } from './adapters/http/directory.controller.js';
import { ChannelInternalController } from './adapters/http/internal.controller.js';
import { ChannelMessagesController } from './adapters/http/messages.controller.js';
import { ChannelSidecarSecretGuard } from './adapters/http/guards/sidecar-secret.guard.js';
import { ChannelSecrets } from './application/ports/secrets.js';
import { ChannelBindings } from './application/use_cases/bindings.js';
import { ChannelBots } from './application/use_cases/bots.js';
import { ChannelSend } from './application/use_cases/send.js';
import { ChannelTurn } from './application/use_cases/turn.js';
import { ListChannelDirectory } from './application/use_cases/list-directory.js';
import { BindingRepository } from './domain/bindings.js';
import { BotCredentialRepository } from './domain/bots.js';
import { ChannelKeyring } from './infrastructure/crypto/channel-secrets.js';
import { PrismaBindings } from './infrastructure/persistence/bindings.js';
import { PrismaBots } from './infrastructure/persistence/bots.js';

/**
 * IM channel bindings + bot credentials + sidecar internal APIs.
 *
 * Platform protocol stacks live in `apps/channel` (QwenPaw). This module only
 * owns Lucent user mapping, pairing, sealed bot secrets, and assistant turns.
 */
@Module({
  imports: [AuthModule, AssistantModule],
  controllers: [
    ChannelDirectoryController,
    ChannelBindingsController,
    ChannelBotsController,
    ChannelMessagesController,
    ChannelInternalController,
  ],
  providers: [
    PrismaBindings,
    { provide: BindingRepository, useExisting: PrismaBindings },
    PrismaBots,
    { provide: BotCredentialRepository, useExisting: PrismaBots },
    ChannelKeyring,
    { provide: ChannelSecrets, useExisting: ChannelKeyring },
    ListChannelDirectory,
    ChannelBindings,
    ChannelBots,
    ChannelSend,
    ChannelTurn,
    ChannelSidecarSecretGuard,
  ],
  exports: [ChannelBindings, ChannelBots, BindingRepository],
})
export class ChannelsModule {}
