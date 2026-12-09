import { createFileRoute } from '@tanstack/react-router'

import { Landing, promoRouteHead } from '@/components/vibecoding'

/** Same page as `/write/`, with a hero about what accumulates. */
export const Route = createFileRoute('/thread/')({
  head: promoRouteHead,
  component: () => (
    <Landing heroTitle="The more you write, the more it can tell you." />
  ),
})
