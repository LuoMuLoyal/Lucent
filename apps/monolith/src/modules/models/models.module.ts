import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ModelsController } from './adapters/http/models.controller.js';
import { ModelsService } from './application/services/models.js';
import { CredentialVault } from './application/services/credential-vault.js';
import { ModelSecrets } from './application/ports/secrets.js';
import { ProviderRepository } from './domain/provider/providers.js';
import { ModelRepository } from './domain/model/model.js';
import { ConnectionRepository } from './domain/connection/connection.js';
import { CredentialRepository } from './domain/credential/credential.js';
import { SelectionRepository } from './domain/selection/selection.js';
import { OAuthStateRepository } from './domain/oauth/oauth-state.js';
import { ModelKeyring } from './infrastructure/crypto/model-keyring.js';
import { PrismaModelProviders } from './infrastructure/persistence/providers.js';
import { PrismaModels } from './infrastructure/persistence/models.js';
import { PrismaModelConnections } from './infrastructure/persistence/connections.js';
import { PrismaModelCredentials } from './infrastructure/persistence/credentials.js';
import { PrismaModelSelections } from './infrastructure/persistence/selections.js';
import { PrismaOAuthStates } from './infrastructure/persistence/oauth-states.js';

@Module({
  imports: [AuthModule],
  controllers: [ModelsController],
  providers: [
    PrismaModelProviders,
    { provide: ProviderRepository, useExisting: PrismaModelProviders },
    PrismaModels,
    { provide: ModelRepository, useExisting: PrismaModels },
    PrismaModelConnections,
    { provide: ConnectionRepository, useExisting: PrismaModelConnections },
    PrismaModelCredentials,
    { provide: CredentialRepository, useExisting: PrismaModelCredentials },
    PrismaModelSelections,
    { provide: SelectionRepository, useExisting: PrismaModelSelections },
    PrismaOAuthStates,
    { provide: OAuthStateRepository, useExisting: PrismaOAuthStates },
    ModelKeyring,
    { provide: ModelSecrets, useExisting: ModelKeyring },
    CredentialVault,
    ModelsService,
  ],
  exports: [ModelsService],
})
export class ModelsModule {}
