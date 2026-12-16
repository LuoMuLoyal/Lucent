export { PrismaModule } from './prisma.module.js';
export { PrismaService } from './prisma.service.js';
export {
  softDeleteExtension,
  applySoftDeleteExtension,
} from './prisma.extension.js';
export type { ExtendedPrismaClient } from './prisma.extension.js';
export {
  PostgresExtensionProbeService,
  POSTGRES_EXTENSION_NAMES,
} from './postgres-extension.probe.js';
export type {
  PostgresExtensionName,
  PostgresExtensionPresence,
  PostgresExtensionProbeResult,
} from './postgres-extension.probe.js';
export {
  buildPostgresExtensionsStatus,
  normalizeVectorProvider,
} from './postgres-extension.status.js';
export type {
  PostgresExtensionRow,
  PostgresExtensionsStatus,
  VectorProviderChoice,
} from './postgres-extension.status.js';
