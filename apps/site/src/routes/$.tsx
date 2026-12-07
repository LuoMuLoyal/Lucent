import { createFileRoute } from '@tanstack/react-router'

/**
 * Not found.
 *
 * Deliberately standalone: it does not render the IDE shell, load analytics, or
 * depend on the content source. An unknown URL is answered by one small page, so
 * a broken route cannot take the shell down with it.
 */
export const Route = createFileRoute('/$')({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'robots', content: 'noindex' },
      { title: 'Page not found · ThinkRail' },
    ],
  }),
  component: NotFound,
})

function NotFound() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '1.5rem',
        font: '1rem/1.5 system-ui, sans-serif',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <h1>Page not found</h1>
        <p>The page you&rsquo;re looking for doesn&rsquo;t exist.</p>
        <a href="/">Go to the home page</a>
      </div>
    </main>
  )
}