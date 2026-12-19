import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { ProblemDetailsDto } from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { DeleteStock } from '../../application/use_cases/delete-stock.js';
import { DeleteTaper } from '../../application/use_cases/delete-taper.js';
import { GetDoseHistory } from '../../application/use_cases/get-dose-history.js';
import { GetTaper } from '../../application/use_cases/get-taper.js';
import { ListStock } from '../../application/use_cases/list-stock.js';
import { SaveStock } from '../../application/use_cases/save-stock.js';
import { SaveTaper } from '../../application/use_cases/save-taper.js';
import {
  doseHistoryResponseSchema,
  queryDoseHistorySchema,
  saveStockSchema,
  saveTaperSchema,
  stockItemSchema,
  stockListResponseSchema,
  taperResponseSchema,
} from './dto/meds.js';
import type {
  QueryDoseHistoryDto,
  SaveStockDto,
  SaveTaperDto,
} from './dto/meds.js';

@ApiTags('Meds')
@ApiBearerAuth('access-token')
@Controller('meds')
export class MedController {
  constructor(
    private readonly listStockUseCase: ListStock,
    private readonly saveStockUseCase: SaveStock,
    private readonly deleteStockUseCase: DeleteStock,
    private readonly getTaperUseCase: GetTaper,
    private readonly saveTaperUseCase: SaveTaper,
    private readonly deleteTaperUseCase: DeleteTaper,
    private readonly getHistoryUseCase: GetDoseHistory,
  ) {}

  @Get('stock')
  @ApiOperation({
    operationId: 'listStock',
    summary: 'List current medicine stock',
  })
  @ApiResponse({
    status: 200,
    description: 'Current medicines with stock data.',
  })
  @SerializeOptions({ schema: stockListResponseSchema })
  async list(@CurrentUser() user: UserPayload) {
    return unwrapResult(this.listStockUseCase.execute(user.sub));
  }

  @Put('stock/:medId')
  @ApiOperation({ operationId: 'saveStock', summary: 'Save medicine stock' })
  @ApiParam({ name: 'medId' })
  @ApiResponse({ status: 200, description: 'The saved stock row.' })
  @ApiResponse({
    status: 404,
    description: 'Medicine not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: stockItemSchema })
  async saveStock(
    @CurrentUser() user: UserPayload,
    @Param('medId') medId: string,
    @Body({ schema: saveStockSchema }) dto: SaveStockDto,
  ) {
    return unwrapResult(this.saveStockUseCase.execute(user.sub, medId, dto));
  }

  @Delete('stock/:medId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteStock', summary: 'Clear medicine stock' })
  @ApiParam({ name: 'medId' })
  @ApiResponse({ status: 204, description: 'Stock cleared.' })
  async deleteStock(
    @CurrentUser() user: UserPayload,
    @Param('medId') medId: string,
  ) {
    await unwrapResult(this.deleteStockUseCase.execute(user.sub, medId));
    return;
  }

  @Get('taper/:medId')
  @ApiOperation({
    operationId: 'getTaper',
    summary: 'Get a medicine taper plan',
  })
  @ApiParam({ name: 'medId' })
  @ApiResponse({
    status: 200,
    description: 'The taper plan (empty when absent).',
  })
  @SerializeOptions({ schema: taperResponseSchema })
  async taper(@CurrentUser() user: UserPayload, @Param('medId') medId: string) {
    return unwrapResult(this.getTaperUseCase.execute(user.sub, medId));
  }

  @Put('taper/:medId')
  @ApiOperation({
    operationId: 'saveTaper',
    summary: 'Save a medicine taper plan',
  })
  @ApiParam({ name: 'medId' })
  @ApiResponse({ status: 200, description: 'The saved taper plan.' })
  @ApiResponse({
    status: 404,
    description: 'Medicine not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: taperResponseSchema })
  async saveTaper(
    @CurrentUser() user: UserPayload,
    @Param('medId') medId: string,
    @Body({ schema: saveTaperSchema }) dto: SaveTaperDto,
  ) {
    return unwrapResult(this.saveTaperUseCase.execute(user.sub, medId, dto));
  }

  @Delete('taper/:medId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteTaper',
    summary: 'Delete a medicine taper plan',
  })
  @ApiParam({ name: 'medId' })
  @ApiResponse({ status: 204, description: 'Taper plan deleted.' })
  async deleteTaper(
    @CurrentUser() user: UserPayload,
    @Param('medId') medId: string,
  ) {
    await unwrapResult(this.deleteTaperUseCase.execute(user.sub, medId));
    return;
  }

  @Get('history')
  @ApiOperation({
    operationId: 'getDoseHistory',
    summary: 'Monthly dose-log history grouped by day',
  })
  @ApiResponse({ status: 200, description: 'Dose history for the month.' })
  @SerializeOptions({ schema: doseHistoryResponseSchema })
  async history(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryDoseHistorySchema }) query: QueryDoseHistoryDto,
  ) {
    return unwrapResult(this.getHistoryUseCase.execute(user.sub, query.month));
  }
}

registerResponseSchema({
  path: '/api/v1/meds/stock',
  method: 'get',
  componentName: 'StockListResponse',
  schema: stockListResponseSchema,
  description: 'Current medicines with stock data.',
});
registerResponseSchema({
  path: '/api/v1/meds/stock/{medId}',
  method: 'put',
  componentName: 'StockItem',
  schema: stockItemSchema,
  description: 'The saved stock row.',
});
registerResponseSchema({
  path: '/api/v1/meds/taper/{medId}',
  method: 'get',
  componentName: 'TaperResponse',
  schema: taperResponseSchema,
  description: 'The taper plan (empty when absent).',
});
registerResponseSchema({
  path: '/api/v1/meds/taper/{medId}',
  method: 'put',
  componentName: 'TaperResponse',
  schema: taperResponseSchema,
  description: 'The saved taper plan.',
});
registerResponseSchema({
  path: '/api/v1/meds/history',
  method: 'get',
  componentName: 'DoseHistoryResponse',
  schema: doseHistoryResponseSchema,
  description: 'Dose history for the month.',
});
