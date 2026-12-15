import { z } from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { Notifications } from '@/features/notifications'

const notificationsSearchSchema = z.object({
  status: z
    .enum(['sent', 'failed', 'not_configured', 'skipped', 'pending'])
    .optional()
    .catch(undefined),
  page: z.number().int().min(1).optional().catch(1),
})

export const Route = createFileRoute('/_authenticated/notifications/')({
  beforeLoad: () => requirePermission('ops:read'),
  validateSearch: notificationsSearchSchema,
  component: Notifications,
})
