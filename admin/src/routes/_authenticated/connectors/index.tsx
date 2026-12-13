import z from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { Connectors } from '@/features/connectors'

const connectorsSearchSchema = z.object({
  q: z.string().optional().catch(undefined),
  status: z
    .enum(['ready', 'unreachable', 'auth_expired', 'needs_auth'])
    .optional()
    .catch(undefined),
  enabled: z.enum(['true', 'false']).optional().catch(undefined),
  userId: z.string().uuid().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(1),
})

export const Route = createFileRoute('/_authenticated/connectors/')({
  beforeLoad: () => requirePermission('ops:read'),
  validateSearch: connectorsSearchSchema,
  component: Connectors,
})
