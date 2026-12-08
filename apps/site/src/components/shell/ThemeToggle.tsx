import { useTheme } from 'fumadocs-ui/provider/base'

/**
 * Theme switch for the IDE title bar.
 *
 * fumadocs' provider owns the theme: it writes the `dark` class onto `<html>`
 * and persists the choice. The shell used to keep a second copy — a
 * `data-theme` attribute, its own `thinkrail-site-theme` key and its own
 * toggle script — and only the shell's pages ever ran that script. The docs
 * pages therefore never received a theme at all, which is how they rendered
 * with a dark `body` under light fumadocs tokens.
 *
 * One owner. This button just asks the provider to flip.
 */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'

  return (
    <button
      type="button"
      className="theme-toggle"
      // `resolvedTheme` is undefined during prerender, so the label would differ
      // from the hydrated one. The class- and icon-level outcome is identical.
      suppressHydrationWarning
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <svg className="i theme-icon-sun" aria-hidden="true"><use href="#i-sun" /></svg>
      <svg className="i theme-icon-moon" aria-hidden="true"><use href="#i-moon" /></svg>
    </button>
  )
}
