export function cls(
  parts: ReadonlyArray<string | false | null | undefined | Record<string, boolean>>,
): string {
  const names: string[] = []
  for (const part of parts) {
    if (!part) continue
    if (typeof part === 'string') names.push(part)
    else {
      for (const [name, on] of Object.entries(part)) if (on) names.push(name)
    }
  }
  return names.join(' ')
}
