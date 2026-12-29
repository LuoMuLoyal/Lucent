import { Module } from '@nestjs/common';
import { DoseModule } from '../dose/dose.module.js';
import { EventsModule } from '../events/events.module.js';
import { RecordModule } from '../record/record.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { ReviewsController } from './adapters/http/reviews.controller.js';
import { EventReviewActionsService } from './application/read_models/actions.js';
import { EventReviewChangesService } from './application/read_models/changes.js';
import { EventReviewFactsService } from './application/read_models/facts.js';
import { EventReviewNextStepService } from './application/read_models/next-step.js';
import { EventReviewService } from './application/read_models/review.js';

@Module({
  imports: [EventsModule, RecordModule, DoseModule, SafetyModule],
  controllers: [ReviewsController],
  providers: [
    EventReviewService,
    EventReviewFactsService,
    EventReviewChangesService,
    EventReviewActionsService,
    EventReviewNextStepService,
  ],
  exports: [EventReviewService],
})
export class ReviewsModule {}
