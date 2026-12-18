import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { I18nLang, I18nService } from 'nestjs-i18n';
import { CurrentUser } from '../../../auth/index.js';

import { Public } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';

import {
  medicineDetailQuerySchema,
  medicineSearchQuerySchema,
} from './dto/source.js';
import type {
  MedicineDetailQueryDto,
  MedicineSearchQueryDto,
} from './dto/source.js';

import {
  medicineDetailResponseSchema,
  medicineSearchResponseSchema,
} from './dto/resource.js';

import { medicineSequenceDataSchema } from './dto/sequence.js';

import { medicineNetworkQuerySchema } from './dto/network.js';
import type { MedicineNetworkQueryDto } from './dto/network.js';
import { medicineNetworkSchema } from './dto/network.js';

import {
  medicineSafetyTipResponseSchema,
  medicineSafetyTipsResponseSchema,
} from './dto/safety-tip.js';

import { recognizeMedicineSchema } from './dto/recognition.js';
import type { RecognizeMedicineDto } from './dto/recognition.js';
import { medicineRecognitionAsyncResponseSchema } from './dto/recognition.response.js';
import { medicineRecognitionResponseSchema } from './dto/recognition.response.js';
import { runRiskCheckSchema } from './dto/risk-check.js';
import type { RunRiskCheckDto } from './dto/risk-check.js';
import {
  medicineRiskCheckRecordResponseSchema,
  medicineRiskCheckRecordsResponseSchema,
} from './dto/risk-check.response.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { MEDICINES_BYPASS_CACHE_HEADER } from '../../application/ports/cache.js';
import { MedicinesService } from '../../application/use_cases/medicines.js';
import { MedicineSearchReadModel } from '../../application/read_models/medicine-card.js';
import { MedicineDetailReadModel } from '../../application/read_models/medicine-detail.js';
import { MedicineSequenceReadModel } from '../../application/read_models/medicine-sequence.js';
import { ReadMedicineNetwork } from '../../application/use_cases/read-network.js';

import { MedicineRecognitionQueueService } from '../queue/recognition.js';
import { MedicineRiskCheckService } from '../../application/use_cases/check-risk.js';
import {
  createDomainFailure,
  DomainFailureException,
  unwrapResult,
} from '../../../../common/result/index.js';

@ApiTags('Medicines')
@ApiBearerAuth('access-token')
@Controller('medicines')
export class MedicinesController {
  constructor(
    private readonly searchReadModel: MedicineSearchReadModel,
    private readonly detailReadModel: MedicineDetailReadModel,
    private readonly sequenceReadModel: MedicineSequenceReadModel,
    private readonly medicinesService: MedicinesService,
    private readonly recognitionQueueService: MedicineRecognitionQueueService,
    private readonly riskCheckService: MedicineRiskCheckService,
    private readonly networkUseCase: ReadMedicineNetwork,
    private readonly i18n: I18nService,
  ) {}

  // Consumed by Luminous `safety.tip_card` (builtin plugin `luminous.safety-tip`).
  @Public()
  @Get('safety-tips')
  @ApiOperation({
    operationId: 'getSafetyTips',
    summary: 'Get random medication safety tips',
  })
  @ApiQuery({
    name: 'exclude',
    required: false,
    isArray: true,
    type: String,
    description:
      'Safety tip IDs from the last response, used for deduplication',
  })
  @ApiResponse({ status: 200, description: 'Random medication safety tips.' })
  @SerializeOptions({ schema: medicineSafetyTipResponseSchema })
  async getSafetyTips(
    @Query('exclude') exclude?: string | string[],
    @I18nLang() lang?: string,
  ) {
    const normalizedExclude = Array.isArray(exclude)
      ? exclude
      : exclude
        ? [exclude]
        : [];
    const tips = await this.medicinesService.getRandomSafetyTips(
      normalizedExclude,
      lang,
    );
    return tips;
  }

  @Public()
  @Get()
  @ApiOperation({
    operationId: 'search',
    summary: 'Search medicines from a selected knowledge source',
  })
  @ApiHeader({
    name: MEDICINES_BYPASS_CACHE_HEADER,
    required: false,
    description:
      'Set to true/1/no-cache to bypass medicines read cache for this request only.',
  })
  @ApiResponse({
    status: 200,
    description: 'Search results from the selected knowledge source.',
  })
  @SerializeOptions({ schema: medicineSearchResponseSchema })
  async search(
    @Query({ schema: medicineSearchQuerySchema }) query: MedicineSearchQueryDto,
    @Headers(MEDICINES_BYPASS_CACHE_HEADER) bypassCacheHeader?: string,
  ) {
    const result = await unwrapResult(
      this.searchReadModel.searchWithCache(
        query,
        this.shouldBypassCache(bypassCacheHeader),
      ),
    );

    return {
      items: result.items,
      pagination: result.pagination,
    };
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    operationId: 'getDetail',
    summary: 'Get medicine detail from a selected knowledge source',
  })
  @ApiHeader({
    name: MEDICINES_BYPASS_CACHE_HEADER,
    required: false,
    description:
      'Set to true/1/no-cache to bypass medicines read cache for this request only.',
  })
  @ApiParam({ name: 'id', description: 'Medicine id in the selected source' })
  @ApiResponse({
    status: 200,
    description: 'Medicine detail from the selected knowledge source.',
  })
  @SerializeOptions({ schema: medicineDetailResponseSchema })
  async getDetail(
    @Param('id') id: string,
    @Query({ schema: medicineDetailQuerySchema })
    query: MedicineDetailQueryDto,
    @Headers(MEDICINES_BYPASS_CACHE_HEADER) bypassCacheHeader?: string,
  ) {
    const result = await unwrapResult(
      this.detailReadModel.getWithCache(
        id,
        query,
        this.shouldBypassCache(bypassCacheHeader),
      ),
    );
    return result;
  }

  @Public()
  @Get(':id/sequences')
  @ApiOperation({
    operationId: 'getSequences',
    summary: 'Get medicine sequences (drug chains and target sequences)',
  })
  @ApiHeader({
    name: MEDICINES_BYPASS_CACHE_HEADER,
    required: false,
    description:
      'Set to true/1/no-cache to bypass medicines read cache for this request only.',
  })
  @ApiParam({ name: 'id', description: 'Medicine id in the selected source' })
  @ApiResponse({
    status: 200,
    description:
      'Sequences of the drug itself and of its targets. Empty arrays when the source has none.',
  })
  @SerializeOptions({ schema: medicineSequenceDataSchema })
  async getSequences(
    @Param('id') id: string,
    @Query({ schema: medicineDetailQuerySchema })
    query: MedicineDetailQueryDto,
    @Headers(MEDICINES_BYPASS_CACHE_HEADER) bypassCacheHeader?: string,
  ) {
    return unwrapResult(
      this.sequenceReadModel.get(
        id,
        query,
        this.shouldBypassCache(bypassCacheHeader),
      ),
    );
  }

  @Public()
  @Get(':id/network')
  @ApiOperation({
    operationId: 'getMedicineNetwork',
    summary:
      'Neighbourhood graph of one drug (targets + truncated interaction partners)',
    description:
      'Facts only: no inferred edges. Neighbours are capped (default 30, max 100) and taken in index order by partner id, NOT ranked by importance; the response always states how many were omitted (`truncated`) and which ordering was used.',
  })
  @ApiParam({ name: 'id', description: 'DrugBank id of the centre drug' })
  @ApiQuery({
    name: 'depth',
    required: false,
    enum: [1],
    description:
      'Neighbourhood depth. Only 1 is supported: depth 2 on the interaction graph is quadratic and unreadable.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description:
      'Maximum neighbour nodes (1-100, default 30). Deterministic index order, not importance-ranked.',
  })
  @ApiQuery({
    name: 'source',
    required: false,
    enum: ['drugbank', 'cn'],
    description:
      'Knowledge source. Only drugbank has a relation graph; cn returns an empty graph.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Neighbourhood graph. Empty neighbours with truncated=0 when the drug has no relations.',
  })
  @ApiResponse({ status: 404, description: 'Unknown medicine id.' })
  @SerializeOptions({ schema: medicineNetworkSchema })
  async getNetwork(
    @Param('id') id: string,
    @Query({ schema: medicineNetworkQuerySchema })
    query: MedicineNetworkQueryDto,
  ) {
    return unwrapResult(
      this.networkUseCase.execute({
        id,
        source: query.source,
        depth: 1,
        limit: query.limit,
      }),
    );
  }

  private shouldBypassCache(value: string | undefined): boolean {
    if (!value) {
      return false;
    }

    const normalized = value.trim().toLowerCase();
    return (
      normalized === '1' ||
      normalized === 'true' ||
      normalized === 'yes' ||
      normalized === 'no-cache'
    );
  }

  // ── Medicine Risk Check ──────────────────────────────────────────

  @Get('risk-check')
  @ApiOperation({
    operationId: 'getRiskCheck',
    summary: 'Get latest medicine risk check records',
  })
  @ApiResponse({
    status: 200,
    description: 'Latest static and LLM medicine risk check records.',
  })
  @SerializeOptions({ schema: medicineRiskCheckRecordsResponseSchema })
  async getRiskCheck(@CurrentUser() user: UserPayload) {
    const records = await this.riskCheckService.getRecords(user.sub);
    return records;
  }

  @Post('risk-check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'runRiskCheck',
    summary: 'Run medicine risk check (static or LLM)',
  })
  @ApiResponse({
    status: 200,
    description: 'The created medicine risk check record.',
  })
  @SerializeOptions({ schema: medicineRiskCheckRecordResponseSchema })
  async runRiskCheck(
    @CurrentUser() user: UserPayload,
    @Body({ schema: runRiskCheckSchema }) dto: RunRiskCheckDto,
  ) {
    if (dto.candidate != null && dto.type === 'llm') {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: this.i18n.t('medicine.candidate_static_only'),
        }),
      );
    }

    const record = await unwrapResult(
      dto.type === 'llm'
        ? this.riskCheckService.runLlmCheck(user.sub)
        : this.riskCheckService.runStaticCheck(user.sub, dto.candidate),
    );
    return record;
  }

  // ── AI Medicine Box Recognition ──────────────────────────────────

  @Post('recognize')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'recognize',
    summary: 'AI recognize medicine box image and extract medicine info',
  })
  @ApiResponse({
    status: 200,
    description: 'Recognized medicine fields, null when not extractable.',
  })
  @SerializeOptions({ schema: medicineRecognitionResponseSchema })
  async recognize(
    @CurrentUser() _user: UserPayload,
    @Body({ schema: recognizeMedicineSchema }) dto: RecognizeMedicineDto,
  ) {
    return await this.medicinesService.recognizeMedicine(dto.imageUrl);
  }

  @Post('recognize/async')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'enqueueMedicineRecognition',
    summary: 'Enqueue async medicine box image recognition',
  })
  @ApiResponse({
    status: 200,
    description:
      'Returns either a queued jobId or the synchronous recognition resource when the queue is unavailable.',
  })
  @SerializeOptions({ schema: medicineRecognitionAsyncResponseSchema })
  async recognizeAsync(
    @CurrentUser() user: UserPayload,
    @Body({ schema: recognizeMedicineSchema }) dto: RecognizeMedicineDto,
  ) {
    if (this.recognitionQueueService.isConfigured) {
      const jobId = await this.recognitionQueueService.enqueue(
        user.sub,
        dto.imageUrl,
      );
      if (jobId != null) {
        return { jobId };
      }
    }

    // Fallback: run synchronously when Redis is not available
    const result = await this.medicinesService.recognizeMedicine(dto.imageUrl);
    return { result };
  }

  @SkipThrottle()
  @Get('recognize/status/:jobId')
  @ApiOperation({
    operationId: 'recognizeStatus',
    summary: 'Poll async medicine recognition status',
  })
  @ApiResponse({
    status: 200,
    description: 'Job status (pending, completed, or failed)',
  })
  async recognizeStatus(
    @CurrentUser() user: UserPayload,
    @Param('jobId') jobId: string,
  ) {
    const status = await this.recognitionQueueService.getStatus(
      jobId,
      user.sub,
    );
    if (status == null) {
      return { status: 'not_found' };
    }
    return status;
  }
}

registerResponseSchema({
  path: '/api/v1/medicines/safety-tips',
  method: 'get',
  componentName: 'MedicineSafetyTipResponse',
  schema: medicineSafetyTipsResponseSchema,
  description: 'Random medication safety tips.',
});

registerResponseSchema({
  path: '/api/v1/medicines',
  method: 'get',
  componentName: 'MedicineSearchResponse',
  schema: medicineSearchResponseSchema,
  description: 'Search results from the selected knowledge source.',
});

registerResponseSchema({
  path: '/api/v1/medicines/{id}',
  method: 'get',
  componentName: 'MedicineDetailResponse',
  schema: medicineDetailResponseSchema,
  description: 'Medicine detail from the selected knowledge source.',
});

registerResponseSchema({
  path: '/api/v1/medicines/{id}/sequences',
  method: 'get',
  componentName: 'MedicineSequenceResponse',
  schema: medicineSequenceDataSchema,
  description:
    'Sequences of the drug itself and of its targets. Empty arrays when the source has none.',
});

registerResponseSchema({
  path: '/api/v1/medicines/{id}/network',
  method: 'get',
  componentName: 'MedicineNetworkResponse',
  schema: medicineNetworkSchema,
  description:
    'Neighbourhood graph of one drug: facts only, capped neighbours, and an explicit truncated count.',
});

registerResponseSchema({
  path: '/api/v1/medicines/risk-check',
  method: 'get',
  componentName: 'MedicineRiskCheckRecordsResponse',
  schema: medicineRiskCheckRecordsResponseSchema,
  description: 'Latest static and LLM medicine risk check records.',
});

registerResponseSchema({
  path: '/api/v1/medicines/risk-check',
  method: 'post',
  componentName: 'MedicineRiskCheckRecordResponse',
  schema: medicineRiskCheckRecordResponseSchema,
  description: 'The created medicine risk check record.',
});

registerResponseSchema({
  path: '/api/v1/medicines/recognize',
  method: 'post',
  componentName: 'MedicineRecognitionResponse',
  schema: medicineRecognitionResponseSchema,
  description:
    'Recognized medicine fields, null when the model could not extract them.',
});

registerResponseSchema({
  path: '/api/v1/medicines/recognize/async',
  method: 'post',
  componentName: 'MedicineRecognitionJob',
  schema: medicineRecognitionAsyncResponseSchema,
  description:
    'Returns either a queued jobId or the synchronous recognition resource when the queue is unavailable.',
});
