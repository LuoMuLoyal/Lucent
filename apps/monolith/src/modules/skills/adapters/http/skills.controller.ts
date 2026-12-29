import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { SkillsService } from '../../application/skills.service.js';
import {
  deletedSchema,
  listQuerySchema,
  skillListSchema,
  skillPatchSchema,
  skillViewSchema,
  skillWriteSchema,
  type ListQueryDto,
  type SkillPatchDto,
  type SkillWriteDto,
} from './dto.js';

const DEFAULT_LIMIT = 50;

@ApiTags('Skills')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('skills')
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Get()
  @ApiOperation({ operationId: 'listSkills', summary: 'List installed skills' })
  @SerializeOptions({ schema: skillListSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: listQuerySchema }) query: ListQueryDto,
  ) {
    return unwrapResult(
      this.skills.list(user.sub, query.limit ?? DEFAULT_LIMIT),
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ operationId: 'createSkill', summary: 'Install a skill' })
  @SerializeOptions({ schema: skillViewSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: skillWriteSchema }) body: SkillWriteDto,
  ) {
    return unwrapResult(this.skills.create(user.sub, body));
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updateSkill', summary: 'Update a skill' })
  @SerializeOptions({ schema: skillViewSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: skillPatchSchema }) body: SkillPatchDto,
  ) {
    return unwrapResult(this.skills.update(user.sub, id, body));
  }

  @Delete(':id')
  @ApiOperation({ operationId: 'deleteSkill', summary: 'Remove a skill' })
  @SerializeOptions({ schema: deletedSchema })
  async remove(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.skills.remove(user.sub, id));
  }
}

registerResponseSchema({
  path: '/api/v1/skills',
  method: 'get',
  componentName: 'SkillListResponse',
  schema: skillListSchema,
  description: 'Installed skills.',
});

registerResponseSchema({
  path: '/api/v1/skills',
  method: 'post',
  componentName: 'SkillResponse',
  schema: skillViewSchema,
  description: 'Installed skill.',
});

registerResponseSchema({
  path: '/api/v1/skills/{id}',
  method: 'patch',
  componentName: 'SkillResponse',
  schema: skillViewSchema,
  description: 'Updated skill.',
});

registerResponseSchema({
  path: '/api/v1/skills/{id}',
  method: 'delete',
  componentName: 'SkillDeletedResponse',
  schema: deletedSchema,
  description: 'Skill removed.',
});
