/**
 * Which rail entry stands for the page the reader is on.
 *
 * The rail holds two kinds of entry. A route entry names another document; a
 * `#fragment` entry names a section of the document being rendered. The page
 * itself is always represented by its first entry — every shell page opens with
 * a README-style section that *is* the page.
 *
 * ## Why this is computed in markup and not in the client script
 *
 * Both rails listed their entries without a current one and relied on
 * `lib/client/main.ts` to add it after hydration. That is a visible flash on
 * load: the rail renders unhighlighted, then jumps. The prerendered HTML has to
 * carry the state, because it is the only state that is certain before scroll
 * tracking starts.
 *
 * ## Why the fragment case needs a rule of its own
 *
 * A page whose rail is entirely fragments (the landing page, `/personal/`) has
 * no route entry to match a pathname against. Comparing a `#anchor` to
 * `location.pathname` never matches, so such a page needs the first entry to
 * stand for the document.
 */

export interface RailLink {
  href: string
}

/** True when the entry at `index` should be marked as the current one. */
export function railEntryIsCurrent(
  links: readonly RailLink[],
  pathname: string,
  index: number,
): boolean {
  const normalize = (value: string) => value.replace(/\/+$/, '')
  const fragmentsOnly = links.every((link) => link.href.startsWith('#'))
  const href = links[index]?.href ?? ''

  if (href.startsWith('#')) return fragmentsOnly && index === 0
  return normalize(pathname) === normalize(href.split('#')[0] ?? href)
}
