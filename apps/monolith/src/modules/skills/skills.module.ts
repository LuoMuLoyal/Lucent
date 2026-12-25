import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SkillsController } from './adapters/http/skills.controller.js';
import { SkillsService } from './application/skills.service.js';
import { SkillRepository } from './domain/skill.js';
import { PrismaSkills } from './infrastructure/persistence/skills.repository.js';

@Module({
  imports: [AuthModule],
  controllers: [SkillsController],
  providers: [
    PrismaSkills,
    { provide: SkillRepository, useExisting: PrismaSkills },
    SkillsService,
  ],
  exports: [SkillsService],
})
export class SkillsModule {}
