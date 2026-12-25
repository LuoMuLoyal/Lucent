import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/index.js';
import {
  ASSISTANT_LIGHTRAG,
  ASSISTANT_SEMANTICA,
} from './application/ports/retrieval.js';
import { ASSISTANT_HYPERGRAPH } from './application/ports/hypergraph.js';
import { ASSISTANT_QA_CHUNK_REPOSITORY } from './application/ports/qa-chunks.js';
import { QaChunksAdminService } from './application/use_cases/qa-chunks-admin.js';
import { HypergraphClient } from './infrastructure/retrieval/hypergraph-client.js';
import { LightragClientService } from './infrastructure/retrieval/lightrag-client.js';
import { SemanticaClientService } from './infrastructure/retrieval/semantica-client.js';
import { AssistantQaChunksRepository } from './infrastructure/persistence/qa-chunks.js';

/**
 * Retrieval sidecars and the QA corpus editorial surface.
 *
 * Admin imports this module instead of AssistantModule so the console does not
 * pull the assistant runtime graph (which itself imports AdminModule).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    LightragClientService,
    { provide: ASSISTANT_LIGHTRAG, useExisting: LightragClientService },
    SemanticaClientService,
    { provide: ASSISTANT_SEMANTICA, useExisting: SemanticaClientService },
    HypergraphClient,
    { provide: ASSISTANT_HYPERGRAPH, useExisting: HypergraphClient },
    AssistantQaChunksRepository,
    QaChunksAdminService,
    {
      provide: ASSISTANT_QA_CHUNK_REPOSITORY,
      useExisting: AssistantQaChunksRepository,
    },
  ],
  exports: [
    LightragClientService,
    ASSISTANT_LIGHTRAG,
    SemanticaClientService,
    ASSISTANT_SEMANTICA,
    HypergraphClient,
    ASSISTANT_HYPERGRAPH,
    QaChunksAdminService,
  ],
})
export class CorpusModule {}
