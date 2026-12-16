/**
 * Probes which PostgreSQL extensions are installed in the connected database.
 *
 * Used by admin dependencies / doctor surfaces so operators on plain Postgres
 * (no lucent-db image) see what is missing and what soft-degrades:
 * - `vector` — required when VECTOR_PROVIDER=pgvector
 * - `pg_trgm` — required by historical migrations (GIN trigram indexes)
 * - `zhparser` — optional; Chinese FTS config only (app hot path uses ILIKE)
 */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

export const POSTGRES_EXTENSION_NAMES = [
  'vector',
  'pg_trgm',
  'zhparser',
] as const;

export type PostgresExtensionName = (typeof POSTGRES_EXTENSION_NAMES)[number];

export type PostgresExtensionPresence = Readonly<
  Record<PostgresExtensionName, boolean>
>;

export type PostgresExtensionProbeResult = {
  ok: boolean;
  extensions: PostgresExtensionPresence;
  /** Set when the catalog query itself failed (DB unreachable, etc.). */
  errorMessage: string | null;
};

const ABSENT: PostgresExtensionPresence = {
  vector: false,
  pg_trgm: false,
  zhparser: false,
};

@Injectable()
export class PostgresExtensionProbeService {
  private readonly logger = new Logger(PostgresExtensionProbeService.name);
  private cached: PostgresExtensionProbeResult | null = null;
  private inFlight: Promise<PostgresExtensionProbeResult> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Cached probe; refreshes only when `force` is true. */
  probe(options?: { force?: boolean }): Promise<PostgresExtensionProbeResult> {
    if (options?.force !== true && this.cached != null) {
      return Promise.resolve(this.cached);
    }
    if (options?.force !== true && this.inFlight != null) {
      return this.inFlight;
    }

    const run = this.runProbe().then((result) => {
      this.cached = result;
      this.inFlight = null;
      return result;
    });
    this.inFlight = run;
    return run;
  }

  private async runProbe(): Promise<PostgresExtensionProbeResult> {
    try {
      const rows = await this.prisma.$queryRaw<{ extname: string }[]>`
        SELECT extname
          FROM pg_extension
         WHERE extname IN ('vector', 'pg_trgm', 'zhparser')
      `;
      const present = new Set(rows.map((row) => row.extname));
      const extensions: PostgresExtensionPresence = {
        vector: present.has('vector'),
        pg_trgm: present.has('pg_trgm'),
        zhparser: present.has('zhparser'),
      };
      return { ok: true, extensions, errorMessage: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Postgres extension probe failed: ${message}`);
      return { ok: false, extensions: ABSENT, errorMessage: message };
    }
  }
}
