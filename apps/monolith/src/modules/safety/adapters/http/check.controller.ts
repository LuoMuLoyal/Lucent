import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { I18nService } from 'nestjs-i18n';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import {
  createDomainFailure,
  DomainFailureException,
  unwrapResult,
} from '../../../../common/result/index.js';
import { MedicineRiskCheckService } from '../../application/use_cases/check-risk.js';
import { runRiskCheckSchema } from './dto/risk-check.js';
import type { RunRiskCheckDto } from './dto/risk-check.js';
import {
  medicineRiskCheckRecordResponseSchema,
  medicineRiskCheckRecordsResponseSchema,
} from './dto/risk-check.response.js';

@ApiTags('Safety')
@ApiBearerAuth('access-token')
@Controller('safety')
export class CheckController {
  constructor(
    private readonly riskCheckService: MedicineRiskCheckService,
    private readonly i18n: I18nService,
  ) {}

  @Get()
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
    return this.riskCheckService.getRecords(user.sub);
  }

  @Post()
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

    return unwrapResult(
      dto.type === 'llm'
        ? this.riskCheckService.runLlmCheck(user.sub)
        : this.riskCheckService.runStaticCheck(user.sub, dto.candidate),
    );
  }
}

registerResponseSchema({
  path: '/api/v1/safety',
  method: 'get',
  componentName: 'MedicineRiskCheckRecordsResponse',
  schema: medicineRiskCheckRecordsResponseSchema,
  description: 'Latest static and LLM medicine risk check records.',
});

registerResponseSchema({
  path: '/api/v1/safety',
  method: 'post',
  componentName: 'MedicineRiskCheckRecordResponse',
  schema: medicineRiskCheckRecordResponseSchema,
  description: 'The created medicine risk check record.',
});
