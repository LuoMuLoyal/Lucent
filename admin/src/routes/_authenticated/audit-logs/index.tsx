import z from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { AuditLogs } from '@/features/audit-logs'

const auditLogsSearchSchema = z.object({
  action: z.string().optional().catch(undefined),
  resourceType: z.string().optional().catch(undefined),
  actorUserId: z.string().uuid().optional().catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(1),
})

export const Route = createFileRoute('/_authenticated/audit-logs/')({
  beforeLoad: () => requirePermission('audit:read'),
  validateSearch: auditLogsSearchSchema,
  component: AuditLogs,
})
