import { site } from '@/lib/sites'

/**
 * Status bar copyright.
 *
 * Both the owner and the licence are links: a visitor checking either one wants
 * the authoritative page, and this bar is the only place they are stated. The
 * year is computed so the string cannot go stale.
 */
export function Copyright() {
  const year = new Date().getFullYear()

  return (
    <>
      Copyright © {year}{' '}
      <a href="https://github.com/LuoMuLoyal" target="_blank" rel="noopener noreferrer">
        LuoMuLoyal
      </a>{' '}
      <span className="sb-sep" aria-hidden="true">
        ·
      </span>{' '}
      <a
        className="sb-license"
        href={`${site.github}/blob/main/LICENSE`}
        target="_blank"
        rel="noopener noreferrer"
      >
        MIT License
      </a>
    </>
  )
}
