import z from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { Shares } from '@/features/shares'

const sharesSearchSchema = z.object({
  userId: z.string().uuid().optional().catch(undefined),
  status: z
    .enum(['active', 'revoked', 'expired', 'all'])
    .optional()
    .catch(undefined),
  page: z.number().int().min(1).optional().catch(1),
})

export const Route = createFileRoute('/_authenticated/shares/')({
  beforeLoad: () => requirePermission('users:read'),
  validateSearch: sharesSearchSchema,
  component: Shares,
})
