import { Link, createFileRoute } from '@tanstack/react-router'

import { site } from '@/lib/sites'

/**
 * Landing page.
 *
 * Kept deliberately small for now: a product line, the way into the docs, and
 * the download entry point. Marketing copy belongs to the product owner — do
 * not grow this file with placeholder prose.
 */
export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-16">
      <h1 className="text-3xl font-semibold">{site.product}</h1>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          to="/docs/$"
          params={{ _splat: '' }}
          className="rounded-md bg-fd-primary px-4 py-2 text-sm font-medium text-fd-primary-foreground"
        >
          Documentation
        </Link>
        <a
          href={site.releases}
          className="rounded-md border px-4 py-2 text-sm font-medium"
          rel="noreferrer"
          target="_blank"
        >
          Download
        </a>
      </div>
    </main>
  )
}
