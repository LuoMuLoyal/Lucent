import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import {
  RUNTIME_CONFIG_FIELDS,
  type RuntimeConfigKey,
} from '../../../../config/runtime/runtime-config.schema.js';
import {
  fingerprintPrompt,
  RUNTIME_PROMPT_KEYS,
} from '../../../../config/runtime/prompt-registry.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import { QUEUE_NAMES } from '../../../../common/queue/queue-names.js';
import { PrismaService } from '../../../../prisma/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { RetentionService } from '../../../retention/index.js';
import type {
  AdminExportRetryResponseDto,
  AdminKnowledgeImportsSummaryDto,
  AdminLightragReindexBodyDto,
  AdminLightragReindexResponseDto,
  AdminRetentionRunResponseDto,
  AdminRuntimeConfigSnapshotDto,
} from '../../adapters/http/dto/ops.js';

const LIGHTRAG_BATCH_SIZE = 25;
const PROMPT_KEY_SET = new Set<string>(RUNTIME_PROMPT_KEYS);

@Injectable()
export class AdminOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditLog: AuditLogService,
    private readonly retention: RetentionService,
    private readonly queueFactory: BullmqQueueFactory,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  getRuntimeConfigSnapshot(): AdminRuntimeConfigSnapshotDto {
    if (this.runtimeConfig == null) {
      return {
        version: 'env#0',
        source: 'env',
        revision: null,
        seq: 0,
        values: {},
        promptFingerprints: {},
        generatedAt: new Date().toISOString(),
      };
    }

    const snapshot = this.runtimeConfig.getSnapshot();
    const values: Record<string, unknown> = {};
    const promptFingerprints: Record<string, string | null> = {};

    for (const key of Object.keys(RUNTIME_CONFIG_FIELDS) as RuntimeConfigKey[]) {
      const raw = snapshot.values[key];
      if (PROMPT_KEY_SET.has(key)) {
        promptFingerprints[key] =
          typeof raw === 'string' && raw.length > 0
            ? fingerprintPrompt(raw)
            : null;
        continue;
      }
      values[key] = raw ?? null;
    }

    return {
      version: snapshot.version,
      source: snapshot.source,
      revision: snapshot.revision,
      seq: snapshot.seq,
      values,
      promptFingerprints,
      generatedAt: new Date().toISOString(),
    };
  }

  async runRetention(
    actorUserId: string,
    dryRun: boolean,
  ): Promise<AdminRetentionRunResponseDto> {
    const categories = await this.retention.runCleanup({ dryRun });
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: dryRun
          ? 'admin.ops.retention.dry_run'
          : 'admin.ops.retention.run',
        resourceType: 'retention',
        metadata: { dryRun, categories },
      }),
    );
    return {
      dryRun,
      categories,
      generatedAt: new Date().toISOString(),
    };
  }

  async knowledgeImportsSummary(): Promise<AdminKnowledgeImportsSummaryDto> {
    const [grouped, recent] = await Promise.all([
      this.prisma.drugSourceImport.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.drugSourceImport.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          sourceKey: true,
          sourceName: true,
          status: true,
          importedRowCount: true,
          rejectedRowCount: true,
          createdAt: true,
        },
      }),
    ]);

    const byStatus: Record<string, number> = {};
    let total = 0;
    for (const row of grouped) {
      byStatus[row.status] = row._count._all;
      total += row._count._all;
    }

    return {
      total,
      byStatus,
      recent: recent.map((row) => ({
        id: row.id,
        sourceKey: row.sourceKey,
        sourceName: row.sourceName,
        status: row.status,
        importedRowCount: row.importedRowCount,
        rejectedRowCount: row.rejectedRowCount,
        createdAt: row.createdAt.toISOString(),
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  async retryExport(
    actorUserId: string,
    exportRequestId: string,
  ): Promise<AdminExportRetryResponseDto> {
    const row = await this.prisma.exportRequest.findUnique({
      where: { id: exportRequestId },
      select: {
        id: true,
        userId: true,
        status: true,
      },
    });
    if (row == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Export request not found',
      });
    }
    if (row.status !== 'failed' && row.status !== 'unavailable') {
      throw new BadRequestException({
        code: 'INVALID_STATE',
        message: 'Only failed or unavailable export requests can be retried',
      });
    }

    await this.prisma.exportRequest.update({
      where: { id: row.id },
      data: {
        status: 'pending',
        errorMessage: null,
        completedAt: null,
        downloadUrl: null,
        objectKey: null,
        fileName: null,
        fileSizeBytes: null,
      },
    });

    const queue = this.exportQueue();
    let queued = false;
    if (queue != null) {
      await queue.add(
        'export',
        {
          exportRequestId: row.id,
          userId: row.userId,
          language: 'zh',
        },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        },
      );
      queued = true;
    }

    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.ops.export.retry',
        resourceType: 'export_request',
        resourceId: row.id,
        metadata: { targetUserId: row.userId, queued },
      }),
    );

    return { id: row.id, status: 'pending', queued };
  }

  async reindexLightrag(
    actorUserId: string,
    body: AdminLightragReindexBodyDto,
  ): Promise<AdminLightragReindexResponseDto> {
    if (this.configService.get<string>(EnvKey.LIGHTRAG_ENABLED) !== 'true') {
      throw new ServiceUnavailableException({
        code: 'DEPENDENCY_UNAVAILABLE',
        message: 'LightRAG is disabled for this process',
      });
    }

    const chunks = await this.loadLightragChunks(body.workspace, body.limit);
    if (body.dryRun) {
      return {
        workspace: body.workspace,
        dryRun: true,
        reset: body.reset,
        deleted: 0,
        enqueued: 0,
        eligible: chunks.length,
        generatedAt: new Date().toISOString(),
      };
    }

    const client = this.lightragClient(body.workspace);
    let deleted = 0;
    if (body.reset) {
      deleted = await client.reset();
    }

    let enqueued = 0;
    for (let index = 0; index < chunks.length; index += LIGHTRAG_BATCH_SIZE) {
      const batch = chunks.slice(index, index + LIGHTRAG_BATCH_SIZE);
      await client.ingest(
        batch.map((chunk) => chunk.text),
        batch.map((chunk) => chunk.fileSource),
      );
      enqueued += batch.length;
    }

    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.ops.lightrag.reindex',
        resourceType: 'lightrag_workspace',
        resourceId: body.workspace,
        metadata: {
          reset: body.reset,
          deleted,
          enqueued,
          eligible: chunks.length,
        },
      }),
    );

    return {
      workspace: body.workspace,
      dryRun: false,
      reset: body.reset,
      deleted,
      enqueued,
      eligible: chunks.length,
      generatedAt: new Date().toISOString(),
    };
  }

  private exportQueue(): Queue | null {
    const found = this.queueFactory
      .getQueues()
      .find((queue) => queue.name === QUEUE_NAMES.exportQueue);
    return found ?? null;
  }

  private async loadLightragChunks(
    workspace: 'qa' | 'leaflet',
    limit: number | undefined,
  ): Promise<Array<{ text: string; fileSource: string }>> {
    if (workspace === 'qa') {
      const rows = await this.prisma.medicalQaChunk.findMany({
        where: { safetyLabel: { not: 'blocked' } },
        orderBy: { qaId: 'asc' },
        ...(limit === undefined ? {} : { take: limit }),
        select: { qaId: true, question: true, answer: true },
      });
      return rows.map((row) => ({
        text: `问：${row.question}\n答：${row.answer}`,
        fileSource: `qa:${row.qaId}:0`,
      }));
    }

    const rows = await this.prisma.medicineLeafletChunk.findMany({
      orderBy: [
        { leafletId: 'asc' },
        { sourceField: 'asc' },
        { chunkIndex: 'asc' },
      ],
      ...(limit === undefined ? {} : { take: limit }),
      select: {
        leafletId: true,
        sourceField: true,
        chunkText: true,
        chunkIndex: true,
      },
    });
    return rows.map((row) => ({
      text: row.chunkText,
      fileSource: `leaflet:${row.leafletId}:${row.sourceField}:${String(row.chunkIndex)}`,
    }));
  }

  private lightragClient(workspace: 'qa' | 'leaflet') {
    const baseUrl = (
      this.configService.get<string>(EnvKey.LIGHTRAG_BASE_URL) ??
      'http://127.0.0.1:9621'
    ).replace(/\/+$/, '');
    const apiKey = this.configService.get<string>(EnvKey.LIGHTRAG_API_KEY) ?? '';
    const workspaceHeader =
      workspace === 'qa'
        ? (this.configService.get<string>(EnvKey.LIGHTRAG_WORKSPACE_QA) ?? 'qa')
        : (this.configService.get<string>(EnvKey.LIGHTRAG_WORKSPACE_LEAFLET) ??
          'leaflet');

    const request = async (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set('X-API-Key', apiKey);
      headers.set('LIGHTRAG-WORKSPACE', workspaceHeader);
      headers.set('Content-Type', 'application/json');
      const response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers,
      });
      const text = await response.text();
      if (!response.ok) {
        throw new ServiceUnavailableException({
          code: 'DEPENDENCY_UNAVAILABLE',
          message: `LightRAG ${path} → ${String(response.status)}`,
        });
      }
      return text.length > 0 ? (JSON.parse(text) as unknown) : null;
    };

    return {
      ingest: async (texts: string[], fileSources: string[]) => {
        await request('/documents/texts', {
          method: 'POST',
          body: JSON.stringify({ texts, file_sources: fileSources }),
        });
      },
      reset: async () => {
        const pageSize = 200;
        const docIds: string[] = [];
        for (let page = 1; ; page += 1) {
          const payload = (await request('/documents/paginated', {
            method: 'POST',
            body: JSON.stringify({
              page,
              page_size: pageSize,
              sort_field: 'id',
              sort_direction: 'asc',
            }),
          })) as {
            documents?: Array<{ id?: string }>;
            pagination?: { total_count?: number };
          } | null;
          const items = payload?.documents ?? [];
          for (const item of items) {
            if (typeof item.id === 'string' && item.id.length > 0) {
              docIds.push(item.id);
            }
          }
          const total = payload?.pagination?.total_count ?? docIds.length;
          if (items.length === 0 || docIds.length >= total) break;
        }
        for (let index = 0; index < docIds.length; index += LIGHTRAG_BATCH_SIZE) {
          const batch = docIds.slice(index, index + LIGHTRAG_BATCH_SIZE);
          await request('/documents/delete_document', {
            method: 'POST',
            body: JSON.stringify({ doc_ids: batch }),
          });
        }
        return docIds.length;
      },
    };
  }
}
