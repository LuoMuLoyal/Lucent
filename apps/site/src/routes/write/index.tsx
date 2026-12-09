import { createFileRoute } from '@tanstack/react-router'

import { Landing, promoRouteHead } from '@/components/vibecoding'

/**
 * Promo page. `/note/` and `/thread/` are the same page with a different hero.
 * Both canonicalize here.
 */
export const Route = createFileRoute('/write/')({
  head: promoRouteHead,
  component: () => <Landing />,
})
