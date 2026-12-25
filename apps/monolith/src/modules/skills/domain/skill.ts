export interface SkillRecord {
  readonly id: string;
  readonly userId: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly allowedTools: readonly string[] | null;
  readonly enabled: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SkillWrite {
  readonly userId: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly allowedTools: readonly string[] | null;
}

export interface SkillPatch {
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly body?: string | undefined;
  readonly allowedTools?: readonly string[] | null | undefined;
  readonly enabled?: boolean | undefined;
}

export class SkillSlugConflict extends Error {
  constructor() {
    super('skill_slug_conflict');
  }
}

export abstract class SkillRepository {
  abstract list(userId: string, limit: number): Promise<SkillRecord[]>;
  abstract listEnabled(userId: string): Promise<SkillRecord[]>;
  abstract findOwned(userId: string, id: string): Promise<SkillRecord | null>;
  abstract findBySlug(
    userId: string,
    slug: string,
  ): Promise<SkillRecord | null>;
  abstract create(input: SkillWrite): Promise<SkillRecord>;
  abstract update(
    userId: string,
    id: string,
    patch: SkillPatch,
  ): Promise<SkillRecord | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
}
