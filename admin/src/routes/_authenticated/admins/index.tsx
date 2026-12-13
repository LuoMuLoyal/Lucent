import { createFileRoute } from '@tanstack/react-router'
import { requirePermission } from '@/lib/permissions'
import { Admins } from '@/features/admins'

export const Route = createFileRoute('/_authenticated/admins/')({
  beforeLoad: () => requirePermission('admin:manage'),
  component: Admins,
})
