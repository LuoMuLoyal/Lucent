import { createFileRoute } from '@tanstack/react-router'

import { Landing, promoRouteHead } from '@/components/vibecoding'

/** Same page as `/write/`, with a hero about starting from a note. */
export const Route = createFileRoute('/note/')({
  head: promoRouteHead,
  component: () => <Landing heroTitle="It starts from the note you already wrote." />,
})
