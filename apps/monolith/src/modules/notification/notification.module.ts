import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/index.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SummaryModule } from '../summary/summary.module.js';
import { NotificationController } from './notification.controller.js';
import { NotificationService } from './services/notification.service.js';
import { WeeklyInsightSchedulerService } from './services/weekly-insight-scheduler.service.js';

@Module({
  imports: [PrismaModule, NotificationsModule, SummaryModule],
  controllers: [NotificationController],
  providers: [NotificationService, WeeklyInsightSchedulerService],
  exports: [NotificationService, WeeklyInsightSchedulerService],
})
export class NotificationModule {}
