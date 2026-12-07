export function Copyright() {
  const year = new Date().getFullYear()
  return (
    <>
      Copyright © {year}{' '}
      <a href="https://www.jetbrains.com/" target="_blank" rel="noopener noreferrer">
        JetBrains
      </a>{' '}
      InnovationHub <span className="sb-sep" aria-hidden="true">·</span>{' '}
      <span className="sb-license">Apache License 2.0</span>
    </>
  )
}
