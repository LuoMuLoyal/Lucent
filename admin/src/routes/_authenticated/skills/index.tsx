import z from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { Skills } from '@/features/skills'

const skillsSearchSchema = z.object({
  q: z.string().optional().catch(undefined),
  enabled: z.enum(['true', 'false']).optional().catch(undefined),
  userId: z.string().uuid().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(1),
})

export const Route = createFileRoute('/_authenticated/skills/')({
  beforeLoad: () => requirePermission('ops:read'),
  validateSearch: skillsSearchSchema,
  component: Skills,
})
