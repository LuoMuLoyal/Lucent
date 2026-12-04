import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../common/result/index.js';
import { ConnectorSlugConflict } from '../domain/connector.js';
import { SkillRepository, type SkillRecord } from '../domain/skill.js';

const SLUG_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_BODY_CHARS = 32_000;
const MAX_SKILLS = 50;

export interface SkillView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly allowedTools: readonly string[] | null;
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SkillWriteInput {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly allowedTools?: readonly string[] | null | undefined;
}

@Injectable()
export class SkillsService {
  constructor(private readonly repository: SkillRepository) {}

  list(
    userId: string,
    limit: number,
  ): ResultAsync<{ items: SkillView[] }, DomainFailure> {
    return settled(
      this.repository.list(userId, Math.min(limit, MAX_SKILLS)),
    ).map((rows) => ({ items: rows.map(toView) }));
  }

  async listEnabled(userId: string): Promise<
    readonly {
      slug: string;
      name: string;
      description: string;
      allowedTools: readonly string[] | null;
      enabled: boolean;
    }[]
  > {
    const rows = await this.repository.listEnabled(userId);
    return rows.map((row) => ({
      slug: row.slug,
      name: row.name,
      description: row.description,
      allowedTools: row.allowedTools,
      enabled: row.enabled,
    }));
  }

  async readEnabledBody(
    userId: string,
    slug: string,
  ): Promise<{ slug: string; name: string; body: string } | null> {
    const row = await this.repository.findBySlug(userId, slug);
    if (row == null || !row.enabled) return null;
    return { slug: row.slug, name: row.name, body: row.body };
  }

  create(
    userId: string,
    input: SkillWriteInput,
  ): ResultAsync<SkillView, DomainFailure> {
    const invalid = validateSkill(input);
    if (invalid != null) return errAsync(invalid);
    return settled(this.repository.list(userId, MAX_SKILLS)).andThen((rows) => {
      if (rows.length >= MAX_SKILLS) {
        return errAsync(validation('Skill limit reached.'));
      }
      return fromPromise(
        this.repository.create({
          userId,
          slug: input.slug,
          name: input.name,
          description: input.description,
          body: input.body,
          allowedTools: input.allowedTools ?? null,
        }),
        (error) => {
          if (error instanceof ConnectorSlugConflict) {
            return createDomainFailure({
              kind: 'conflict',
              code: 'RESOURCE_CONFLICT',
            });
          }
          throw error;
        },
      ).map(toView);
    });
  }

  update(
    userId: string,
    id: string,
    patch: {
      readonly name?: string | undefined;
      readonly description?: string | undefined;
      readonly body?: string | undefined;
      readonly allowedTools?: readonly string[] | null | undefined;
      readonly enabled?: boolean | undefined;
    },
  ): ResultAsync<SkillView, DomainFailure> {
    if (patch.body != null && patch.body.length > MAX_BODY_CHARS) {
      return errAsync(validation('Skill body is too long.'));
    }
    return settled(this.repository.update(userId, id, patch)).andThen((row) =>
      row == null ? errAsync(missing()) : okAsync(toView(row)),
    );
  }

  remove(
    userId: string,
    id: string,
  ): ResultAsync<{ deleted: true }, DomainFailure> {
    return settled(this.repository.delete(userId, id)).andThen((deleted) =>
      deleted ? okAsync({ deleted: true as const }) : errAsync(missing()),
    );
  }
}

function toView(row: SkillRecord): SkillView {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    body: row.body,
    allowedTools: row.allowedTools,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function validateSkill(input: SkillWriteInput): DomainFailure | null {
  if (!SLUG_PATTERN.test(input.slug)) {
    return validation('Slug must match ^[a-z][a-z0-9_]{0,31}$.');
  }
  if (input.name.trim().length === 0 || input.description.trim().length === 0) {
    return validation('Name and description are required.');
  }
  if (input.body.length > MAX_BODY_CHARS) {
    return validation('Skill body is too long.');
  }
  return null;
}

function settled<T>(promise: Promise<T>): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error: unknown): never => {
    throw error;
  });
}

function missing(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

function validation(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'validation',
    code: 'VALIDATION_FAILED',
    detail,
  });
}
