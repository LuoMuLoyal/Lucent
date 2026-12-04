import type { ToolName } from '../policies/tool-permission.js';

export const LIST_CONNECTORS_TOOL_NAME = 'list_connectors';
export const LIST_SKILLS_TOOL_NAME = 'list_skills';
export const LOAD_SKILL_TOOL_NAME = 'load_skill';

const META_TOOL_NAMES = new Set<string>([
  LIST_CONNECTORS_TOOL_NAME,
  LIST_SKILLS_TOOL_NAME,
  LOAD_SKILL_TOOL_NAME,
]);

export function isAssistantMetaTool(name: string): boolean {
  return META_TOOL_NAMES.has(name);
}

export interface LoadedSkillAllowList {
  readonly slug: string;
  readonly allowedTools: readonly string[] | null;
}

/**
 * Intersects the step's built-in tools with every loaded skill that declares
 * an allow list.
 *
 * A skill with `null` does not narrow. Several lists narrow to their
 * intersection. Skills that are not loaded this conversation are ignored.
 */
export function narrowToolsByLoadedSkills(
  current: readonly ToolName[],
  loadedSlugs: readonly string[],
  skills: readonly LoadedSkillAllowList[],
): ToolName[] {
  const loaded = new Set(loadedSlugs);
  const active = skills.filter(
    (skill) => loaded.has(skill.slug) && skill.allowedTools != null,
  );
  const first = active[0];
  if (first?.allowedTools == null) return [...current];
  let allowed = new Set<string>(first.allowedTools);
  for (const skill of active.slice(1)) {
    const next = new Set(skill.allowedTools ?? []);
    allowed = new Set([...allowed].filter((name) => next.has(name)));
  }
  return current.filter((name) => allowed.has(name));
}
