import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import {
  AppInfoHealthIndicator,
  CacheHealthIndicator,
  DatabaseHealthIndicator,
} from '../../common/index.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { AuditLogModule } from '../audit-log/audit-log.module.js';
import { AuthModule } from './../auth/auth.module.js';
import { UserModule } from '../user/user.module.js';
import { LegalModule } from '../legal/legal.module.js';
import { MedicinesModule } from './../medicines/medicines.module.js';
import { AssistantContentModule } from './../assistant/assistant-content.module.js';
import { ConnectorsModule } from '../connectors/connectors.module.js';
import { SkillsModule } from '../skills/skills.module.js';
import { AdminController } from './admin.controller.js';
import { AdminDataController } from './data.controller.js';
import { AdminAccessService } from './infrastructure/persistence/access.service.js';
import { AdminAdminsService } from './infrastructure/persistence/admins.service.js';
import { AdminConsoleService } from './infrastructure/console/console.service.js';
import { AdminDataService } from './infrastructure/persistence/data.service.js';
import { AdminSharesService } from './infrastructure/persistence/shares.service.js';
import { AdminUserRelatedService } from './infrastructure/persistence/user-related.service.js';
import { AdminConnectorsService } from './infrastructure/persistence/connectors.service.js';
import { AdminSkillsService } from './infrastructure/persistence/skills.service.js';
import { AdminOpsService } from './infrastructure/console/ops.service.js';
import { QueuePanelAuthService } from './infrastructure/console/queue-panel-auth.service.js';
import { QueuePanelService } from './infrastructure/console/queue-panel.service.js';
import { AdminGuard } from './guards/admin.guard.js';
import { AdminPermissionGuard } from './guards/admin-permission.guard.js';
import { RetentionModule } from '../retention/retention.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminNotificationsService } from './infrastructure/persistence/notifications.service.js';

@Module({
  imports: [
    PrismaModule,
    AuditLogModule,
    AuthModule,
    UserModule,
    LegalModule,
    MedicinesModule,
    AssistantContentModule,
    ConnectorsModule,
    SkillsModule,
    RetentionModule,
    NotificationsModule,
    TerminusModule,
  ],
  controllers: [AdminController, AdminDataController],
  providers: [
    AdminAccessService,
    AdminAdminsService,
    AdminConsoleService,
    AdminDataService,
    AdminSharesService,
    AdminUserRelatedService,
    AdminConnectorsService,
    AdminSkillsService,
    AdminOpsService,
    AdminNotificationsService,
    QueuePanelAuthService,
    QueuePanelService,
    AdminGuard,
    AdminPermissionGuard,
    AppInfoHealthIndicator,
    CacheHealthIndicator,
    DatabaseHealthIndicator,
  ],
  exports: [AdminAccessService, AdminGuard, AdminPermissionGuard],
})
export class AdminModule {}
