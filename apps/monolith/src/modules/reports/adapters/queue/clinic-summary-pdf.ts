import { Inject, Injectable, Optional } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import { QUEUE_NAMES } from '../../../../common/queue/queue-names.js';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import { BaseAsyncQueueService } from '../../../../common/index.js';
import { createDomainFailure } from '../../../../common/result/domain-failure.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import {
  CLINIC_SUMMARY_PDF,
  type ClinicSummaryPdf,
} from '../../application/ports/clinic-summary-pdf.js';
import type { ClinicSummaryOptions } from '../../application/use_cases/build-clinic-summary.js';

/**
 * 一次渲染请求的完整输入。
 *
 * 两条来源必须都带在 job 上，否则 worker 只能渲染默认视图：
 * - `scope`：请求方选择的日期/事件范围与字段（`POST .../preview/pdf`）；
 * - `shareToken`：公开分享链接的令牌（`GET .../shared/:token/pdf`，无用户身份）。
 */
interface PdfExportJobData {
  userId?: string;
  locale: string;
  scope?: ClinicSummaryOptions;
  shareToken?: string;
}

export interface PdfExportResult {
  /** Base64-encoded PDF buffer. */
  pdfBase64?: string;
}

const QUEUE_NAME = QUEUE_NAMES.clinicSummaryPdf;
const JOB_NAME = 'export';

/**
 * 同步下载等待 worker 产出的上限。
 *
 * 这个端点的契约是「返回 PDF 文件」而不是「返回 job id」，所以必须等；
 * 但没有上限的等待正是演练里那种「请求挂住 90 秒」的形态。取 30 s：
 * 覆盖满盘下实测 15.8 s 的渲染耗时，再长则让客户端重试而不是继续占着连接。
 */
const DOWNLOAD_WAIT_TIMEOUT_MS = 30_000;

/**
 * BullMQ queue for async Clinic Summary PDF export.
 *
 * When Redis is available, `enqueue()` adds a job to the queue and the worker
 * generates the PDF in the background. The result (base64-encoded PDF) is
 * stored in the cache so the client can poll `getStatus()`.
 *
 * When Redis is not available, `isConfigured` is false and callers should
 * fall back to the synchronous `ClinicSummaryPdfService.exportPdf()` method.
 *
 * ## 为什么下载端点也走这里
 *
 * `pdf-lib` 的渲染是同步 CPU 工作，跑在调用进程的事件循环上。在 `api` 角色里
 * 直接渲染会把主线程占满若干秒，期间所有其他请求（含健康探针）都在排队——
 * 表现为「CPU 不高但整站变慢」，因为瓶颈是事件循环而不是核数。渲染一律
 * 交给 `worker` 进程，`api` 只等待结果。
 */
@Injectable()
export class ClinicSummaryPdfQueueService extends BaseAsyncQueueService<
  PdfExportJobData,
  PdfExportResult
> {
  private readonly clinicSummaryPdfService: ClinicSummaryPdf;

  constructor(
    factory: BullmqQueueFactory,
    @Inject(CACHE_MANAGER) cache: Cache,
    @Inject(CLINIC_SUMMARY_PDF)
    clinicSummaryPdfService: ClinicSummaryPdf,
    @Optional()
    @Inject(RuntimeConfigService)
    runtimeConfig?: RuntimeConfigPort,
  ) {
    super(
      QUEUE_NAME,
      factory,
      cache,
      async (job) =>
        this.processJob(
          job,
          async (data) => ({
            pdfBase64: (await this.renderFor(data)).toString('base64'),
          }),
          'Clinic summary PDF export job failed',
        ),
      runtimeConfig,
    );
    this.clinicSummaryPdfService = clinicSummaryPdfService;
  }

  /**
   * 按 job 数据选择渲染口径。
   *
   * `shareToken` 优先于 `userId`：公开分享链接没有调用者身份，走
   * `exportSharedPdf`（它自己会校验令牌是否仍然有效）。两条都没带是构造
   * 错误，由 here 抛出的依赖失败向上报，而不是渲染一份空文档。
   */
  private async renderFor(data: PdfExportJobData): Promise<Buffer> {
    if (data.shareToken != null) {
      const pdf = await this.clinicSummaryPdfService.exportSharedPdf(
        data.shareToken,
        data.locale,
      );
      if (pdf == null) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'validation',
            code: 'REPORT_SHARE_NOT_FOUND',
            retryable: false,
          }),
        );
      }
      return pdf;
    }

    if (data.userId != null) {
      return this.clinicSummaryPdfService.exportPdf(
        data.userId,
        data.locale,
        data.scope ?? {},
      );
    }

    throw new DomainFailureException(
      createDomainFailure({
        kind: 'dependency',
        code: 'DEPENDENCY_UNAVAILABLE',
        cause: 'pdf_job_missing_identity',
      }),
    );
  }

  async enqueue(userId: string, locale: string): Promise<string | null> {
    if (!this.queue) {
      return null;
    }
    const job = await this.queue.add(JOB_NAME, { userId, locale });
    return job.id ?? null;
  }

  /**
   * 让 worker 渲染并等结果。`null` 表示队列未配置（单进程/本地开发），
   * 调用方应就地渲染。
   */
  async renderAndWait(params: {
    userId?: string;
    locale: string;
    scope?: ClinicSummaryOptions;
    shareToken?: string;
  }): Promise<Buffer | null> {
    const result = await this.enqueueAndWait(async () => {
      if (!this.queue) {
        return null;
      }
      const job = await this.queue.add(JOB_NAME, {
        ...(params.userId != null ? { userId: params.userId } : {}),
        locale: params.locale,
        ...(params.scope != null ? { scope: params.scope } : {}),
        ...(params.shareToken != null ? { shareToken: params.shareToken } : {}),
      });
      return job.id ?? null;
    }, DOWNLOAD_WAIT_TIMEOUT_MS);
    if (result == null || result.pdfBase64 == null) {
      return null;
    }
    return Buffer.from(result.pdfBase64, 'base64');
  }

  async getStatus(jobId: string, userId: string) {
    return this.pollStatus(jobId, userId);
  }
}
