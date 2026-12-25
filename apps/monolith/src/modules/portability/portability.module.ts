import { Module } from '@nestjs/common';

import { ContextModule } from '../context/context.module.js';
import { DoseModule } from '../dose/dose.module.js';
import { EventsModule } from '../events/events.module.js';
import { RecordModule } from '../record/record.module.js';
import { ReminderModule } from '../reminder/reminder.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UserModule } from '../user/user.module.js';
import { PortabilityController } from './adapters/http/portability.controller.js';
import { PortabilityService } from './application/services/portability.service.js';

@Module({
  imports: [
    UserModule,
    ContextModule,
    RecordModule,
    DoseModule,
    EventsModule,
    ReminderModule,
    SettingsModule,
  ],
  controllers: [PortabilityController],
  providers: [PortabilityService],
  exports: [PortabilityService],
})
export class PortabilityModule {}
