import {
  Controller,
  Get,
  Param,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';

import { eventReviewListQuerySchema } from './dto/list-query.js';
import type { EventReviewListQueryDto } from './dto/list-query.js';
import {
  eventReviewListResponseSchema,
  eventReviewNullableResponseSchema,
  eventReviewResponseSchema,
} from './dto/response.js';
import { EventReviewService } from '../../application/read_models/review.js';

@ApiTags('Reviews')
@ApiBearerAuth('access-token')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly eventReviewService: EventReviewService) {}

  @Get('current')
  @ApiOperation({
    operationId: 'getCurrentReview',
    summary: 'Build the current event review',
  })
  @SerializeOptions({ schema: eventReviewNullableResponseSchema })
  async getCurrentReview(@CurrentUser() user: UserPayload) {
    return await this.eventReviewService.buildCurrent(user.sub);
  }

  @Get()
  @ApiOperation({ operationId: 'listReviews', summary: 'Event review history' })
  @SerializeOptions({ schema: eventReviewListResponseSchema })
  async listReviews(
    @CurrentUser() user: UserPayload,
    @Query({ schema: eventReviewListQuerySchema })
    query: EventReviewListQueryDto,
  ) {
    return await this.eventReviewService.list(user.sub, query);
  }

  @Get(':eventId')
  @ApiOperation({
    operationId: 'getEventReview',
    summary: 'Rebuild and persist the event review',
  })
  @ApiParam({ name: 'eventId' })
  @SerializeOptions({ schema: eventReviewResponseSchema })
  async getEventReview(
    @CurrentUser() user: UserPayload,
    @Param('eventId') eventId: string,
  ) {
    return await this.eventReviewService.buildForEvent(user.sub, eventId);
  }
}

registerResponseSchema({
  path: '/api/v1/user/reviews/current',
  method: 'get',
  componentName: 'EventReviewData',
  schema: eventReviewNullableResponseSchema,
  description:
    'The current event review, or null when the user has no event review.',
});

registerResponseSchema({
  path: '/api/v1/user/reviews',
  method: 'get',
  componentName: 'EventReviewListResponse',
  schema: eventReviewListResponseSchema,
  description: 'Paginated event review history.',
});

registerResponseSchema({
  path: '/api/v1/user/reviews/{eventId}',
  method: 'get',
  componentName: 'EventReviewResponse',
  schema: eventReviewResponseSchema,
  description: 'The event review for the requested event.',
});
