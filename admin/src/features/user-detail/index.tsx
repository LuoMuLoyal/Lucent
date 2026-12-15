import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { getDataResource } from '@/config/data-resources'
import { useCustom, useOne } from '@refinedev/core'
import {
  ArrowLeft,
  BellPlus,
  ExternalLink,
  Eye,
  Shield,
  Sparkles,
  Trash2,
  UserX,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import {
  formatAdminCell,
  humanizeFieldKey,
  pickDisplayColumns,
} from '@/lib/format-admin-value'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { AdminPage } from '@/components/layout/admin-page'
import { SendNotificationDialog } from './send-notification-dialog'

type Row = Record<string, unknown>

interface RelatedSection {
  resource: string
  items: Row[]
  total: number
}

interface RelatedGroup {
  key: string
  sections: RelatedSection[]
}

interface RelatedResponse {
  userId: string
  groups: RelatedGroup[]
}

interface AdminUser {
  id: string
  email: string
  nickname: string | null
  status: string
  isEmailVerified: boolean
  createdAt: string
  lastLoginAt: string | null
  adminRole: string | null
}

const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN', 'EDITOR', 'VIEWER'] as const

const groupLabels: Record<string, string> = {
  account: 'Account',
  health: 'Health',
  medication: 'Medication',
  records: 'Records',
  events: 'Events',
  suggestions: 'Suggestions',
  assistant: 'Assistant',
  notifications: 'Notifications',
  privacy: 'Privacy',
  telemetry: 'Telemetry',
}

function labelFor(resource: string): string {
  return getDataResource(resource)?.label ?? resource
}

function statusBadge(status: string) {
  if (status === 'active') return <Badge variant='secondary'>Active</Badge>
  if (status === 'suspended')
    return <Badge variant='destructive'>Suspended</Badge>
  return <Badge variant='outline'>{status}</Badge>
}

export function UserDetail() {
  const { id } = useParams({ from: '/_authenticated/users/$id' })
  const navigate = useNavigate()
  const permissions = useAuthStore(
    (state) => state.auth.user?.permissions ?? []
  )
  const selfId = useAuthStore((state) => state.auth.user?.id)
  const canWriteUsers = permissions.includes('users:write')
  const canManageAdmins = permissions.includes('admin:manage')

  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [roleOpen, setRoleOpen] = useState(false)
  const [roleDraft, setRoleDraft] = useState<string>('ADMIN')
  const [inspectRow, setInspectRow] = useState<{
    title: string
    row: Row
  } | null>(null)
  const [revokeSessionId, setRevokeSessionId] = useState<string | null>(null)
  const [revokeShareId, setRevokeShareId] = useState<string | null>(null)
  const canManageOps = permissions.includes('ops:write')
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [refreshOpen, setRefreshOpen] = useState(false)
  const [refreshDate, setRefreshDate] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const { result: user, query: userQuery } = useOne<AdminUser>({
    resource: 'users',
    id,
    queryOptions: { retry: false },
  })
  const { result: relatedResult, query: relatedQuery } =
    useCustom<RelatedResponse>({
      url: `/admin/users/${id}/related`,
      method: 'get',
      queryOptions: { retry: false },
    })

  const groups = useMemo(
    () => relatedResult.data?.groups ?? [],
    [relatedResult.data]
  )

  const isSelf = selfId === id
  const isSuperAdminTarget = user?.adminRole === 'SUPER_ADMIN'
  const mutable = canWriteUsers && !isSelf && !isSuperAdminTarget

  const summary = useMemo(
    () => [
      ['Email', user?.email ?? '—'],
      ['Nickname', user?.nickname ?? '—'],
      ['Status', user ? statusBadge(user.status) : '—'],
      ['Email verified', user?.isEmailVerified ? 'Yes' : 'No'],
      ['Admin role', user?.adminRole ?? '—'],
      ['User ID', user?.id ?? id],
      ['Created', user ? new Date(user.createdAt).toLocaleString() : '—'],
      [
        'Last login',
        user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : '—',
      ],
    ],
    [user, id]
  )

  const refetchAll = async () => {
    await Promise.all([userQuery.refetch(), relatedQuery.refetch()])
  }

  const runAction = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    try {
      await action()
      toast.success(success)
      await refetchAll()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const setStatus = (status: 'active' | 'suspended') =>
    runAction(
      () => api.patch(`/admin/users/${id}/status`, { status }),
      status === 'suspended' ? 'User suspended' : 'User reactivated'
    )

  const softDelete = async () => {
    setBusy(true)
    try {
      await api.delete(`/admin/users/${id}`)
      setDeleteOpen(false)
      toast.success('User soft-deleted')
      void navigate({ to: '/users' })
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const saveRole = () =>
    runAction(async () => {
      await api.put(`/admin/admins/${id}`, { role: roleDraft })
      setRoleOpen(false)
    }, 'Admin role updated')

  const revokeRole = () =>
    runAction(
      () => api.delete(`/admin/admins/${id}`),
      'Administrator grant removed'
    )

  const revokeSession = (sessionId: string) =>
    runAction(async () => {
      await api.delete(`/admin/users/${id}/sessions/${sessionId}`)
      setRevokeSessionId(null)
    }, 'Session revoked')

  const revokeShare = (shareId: string) =>
    runAction(async () => {
      await api.delete(`/admin/users/${id}/shares/${shareId}`)
      setRevokeShareId(null)
    }, 'Share link revoked')

  const openResource = (resource: string) => {
    void navigate({ to: '/data', search: { resource, userId: id } })
  }

  const refreshAnalysis = async () => {
    setRefreshing(true)
    try {
      const { data } = await api.post<Record<string, unknown>>(
        `/admin/analysis/${id}/refresh`,
        refreshDate.trim() === '' ? {} : { date: refreshDate.trim() }
      )
      const status =
        typeof data.status === 'string'
          ? data.status
          : typeof data.analysis === 'object' && data.analysis !== null
            ? 'generated'
            : 'done'
      toast.success(`Analysis refresh result: ${status}`)
      setRefreshOpen(false)
      await refetchAll()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <AdminPage
      title={user ? (user.nickname ?? user.email) : 'User'}
      description={user ? user.email : id}
      actions={
        <div className='flex flex-wrap items-center gap-2'>
          {mutable && user?.status === 'active' && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void setStatus('suspended')}
            >
              <UserX />
              Suspend
            </Button>
          )}
          {mutable && user?.status === 'suspended' && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void setStatus('active')}
            >
              Reactivate
            </Button>
          )}
          {canManageAdmins && !isSelf && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => {
                setRoleDraft(user?.adminRole ?? 'ADMIN')
                setRoleOpen(true)
              }}
            >
              <Shield />
              {user?.adminRole ? 'Change role' : 'Grant admin'}
            </Button>
          )}
          {canManageAdmins && !isSelf && user?.adminRole && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void revokeRole()}
            >
              Revoke admin
            </Button>
          )}
          {canManageOps && (
            <>
              <Button
                variant='outline'
                disabled={busy || refreshing}
                onClick={() => setNotifyOpen(true)}
              >
                <BellPlus />
                Send notification
              </Button>
              <Button
                variant='outline'
                disabled={busy || refreshing}
                onClick={() => setRefreshOpen(true)}
              >
                <Sparkles />
                Refresh analysis
              </Button>
            </>
          )}
          {mutable && (
            <Button
              variant='destructive'
              disabled={busy}
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 />
              Soft-delete
            </Button>
          )}
          <Button variant='outline' asChild>
            <Link to='/users'>
              <ArrowLeft />
              Back to users
            </Link>
          </Button>
        </div>
      }
    >
      <Card>
        <CardContent className='py-4'>
          {userQuery.isLoading ? (
            <Skeleton className='h-20 w-full' />
          ) : userQuery.isError || !user ? (
            <p className='text-destructive'>Unable to load this user.</p>
          ) : (
            <dl className='grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4'>
              {summary.map(([label, value]) => (
                <div key={String(label)} className='grid gap-1'>
                  <dt className='text-xs text-muted-foreground'>{label}</dt>
                  <dd className='text-sm break-all'>
                    {typeof value === 'string' || typeof value === 'number'
                      ? formatAdminCell(value)
                      : value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {isSelf && canWriteUsers && (
            <p className='mt-3 text-xs text-muted-foreground'>
              Lifecycle edits are blocked for your own account.
            </p>
          )}
          {isSuperAdminTarget && canWriteUsers && !isSelf && (
            <p className='mt-3 text-xs text-muted-foreground'>
              Super administrators cannot be suspended or deleted here.
            </p>
          )}
        </CardContent>
      </Card>

      {relatedQuery.isLoading ? (
        <Skeleton className='h-64 w-full' />
      ) : relatedQuery.isError ? (
        <p className='text-destructive'>Unable to load related records.</p>
      ) : groups.length === 0 ? (
        <p className='text-muted-foreground'>No related records.</p>
      ) : (
        <Tabs defaultValue={groups[0]?.key}>
          <TabsList className='flex-wrap'>
            {groups.map((group) => (
              <TabsTrigger key={group.key} value={group.key}>
                {groupLabels[group.key] ?? group.key}
              </TabsTrigger>
            ))}
          </TabsList>
          {groups.map((group) => (
            <TabsContent
              key={group.key}
              value={group.key}
              className='grid gap-4'
            >
              {group.sections.map((section) => {
                const columns = pickDisplayColumns(
                  section.items.flatMap((row) => Object.keys(row)),
                  { max: 6 }
                )
                const canRevokeSessions =
                  canWriteUsers && section.resource === 'user-sessions'
                const canRevokeShares =
                  canWriteUsers &&
                  section.resource === 'user-clinic-summary-shares'
                return (
                  <Card key={section.resource}>
                    <CardContent className='grid gap-3 py-4'>
                      <div className='flex items-center justify-between gap-2'>
                        <div className='flex items-center gap-2'>
                          <h2 className='text-sm font-semibold'>
                            {labelFor(section.resource)}
                          </h2>
                          <Badge variant='secondary'>
                            {section.total.toLocaleString()}
                          </Badge>
                        </div>
                        <Button
                          variant='ghost'
                          size='sm'
                          onClick={() => openResource(section.resource)}
                        >
                          Browse all
                          <ExternalLink />
                        </Button>
                      </div>
                      {section.items.length === 0 ? (
                        <p className='text-sm text-muted-foreground'>
                          No records.
                        </p>
                      ) : (
                        <div className='overflow-hidden rounded-md border'>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                {columns.map((column) => (
                                  <TableHead key={column}>
                                    {humanizeFieldKey(column)}
                                  </TableHead>
                                ))}
                                <TableHead className='w-28' />
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {section.items.map((row, index) => {
                                const rowKey = String(
                                  row.id ?? row.userId ?? index
                                )
                                return (
                                  <TableRow key={rowKey}>
                                    {columns.map((column) => (
                                      <TableCell
                                        key={column}
                                        className='max-w-64 truncate'
                                      >
                                        {formatAdminCell(row[column])}
                                      </TableCell>
                                    ))}
                                    <TableCell>
                                      <div className='flex justify-end gap-1'>
                                        <Button
                                          variant='ghost'
                                          size='icon'
                                          aria-label='Inspect row'
                                          onClick={() =>
                                            setInspectRow({
                                              title: labelFor(section.resource),
                                              row,
                                            })
                                          }
                                        >
                                          <Eye />
                                        </Button>
                                        {canRevokeSessions &&
                                          typeof row.id === 'string' &&
                                          row.revokedAt == null && (
                                            <Button
                                              variant='ghost'
                                              size='icon'
                                              aria-label='Revoke session'
                                              disabled={busy}
                                              onClick={() =>
                                                setRevokeSessionId(
                                                  row.id as string
                                                )
                                              }
                                            >
                                              <Trash2 />
                                            </Button>
                                          )}
                                        {canRevokeShares &&
                                          typeof row.id === 'string' && (
                                            <Button
                                              variant='ghost'
                                              size='icon'
                                              aria-label='Revoke share'
                                              disabled={busy}
                                              onClick={() =>
                                                setRevokeShareId(
                                                  row.id as string
                                                )
                                              }
                                            >
                                              <Trash2 />
                                            </Button>
                                          )}
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                )
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </TabsContent>
          ))}
        </Tabs>
      )}

      <Sheet
        open={inspectRow !== null}
        onOpenChange={(open) => !open && setInspectRow(null)}
      >
        <SheetContent className='overflow-y-auto sm:max-w-lg'>
          <SheetHeader>
            <SheetTitle>{inspectRow?.title ?? 'Row'}</SheetTitle>
            <SheetDescription>
              Every field returned by the API.
            </SheetDescription>
          </SheetHeader>
          {inspectRow && (
            <dl className='mt-4 grid gap-3'>
              {Object.entries(inspectRow.row).map(([key, value]) => (
                <div key={key} className='grid gap-1 border-b pb-2'>
                  <dt className='text-xs text-muted-foreground'>
                    {humanizeFieldKey(key)}
                    <span className='ml-2 font-mono text-[10px] opacity-60'>
                      {key}
                    </span>
                  </dt>
                  <dd className='text-sm break-all'>
                    {formatAdminCell(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={roleOpen} onOpenChange={setRoleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {user?.adminRole
                ? 'Change administrator role'
                : 'Grant administrator'}
            </DialogTitle>
            <DialogDescription>
              Requires `admin:manage`. You cannot change your own role.
            </DialogDescription>
          </DialogHeader>
          <div className='grid gap-2'>
            <Label htmlFor='admin-role'>Role</Label>
            <Select value={roleDraft} onValueChange={setRoleDraft}>
              <SelectTrigger id='admin-role'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADMIN_ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant='outline' onClick={() => setRoleOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void saveRole()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title='Soft-delete this user?'
        desc='The account is marked deleted and all sessions are revoked. This cannot be undone from the console.'
        destructive
        confirmText='Soft-delete'
        isLoading={busy}
        handleConfirm={() => void softDelete()}
      />
      <ConfirmDialog
        open={revokeSessionId !== null}
        onOpenChange={(open) => !open && setRevokeSessionId(null)}
        title='Revoke this session?'
        desc='The device will need to sign in again.'
        destructive
        confirmText='Revoke'
        isLoading={busy}
        handleConfirm={() => {
          if (revokeSessionId) void revokeSession(revokeSessionId)
        }}
      />
      <ConfirmDialog
        open={revokeShareId !== null}
        onOpenChange={(open) => !open && setRevokeShareId(null)}
        title='Revoke clinic-summary share?'
        desc='Anyone with the link will lose access.'
        destructive
        confirmText='Revoke'
        isLoading={busy}
        handleConfirm={() => {
          if (revokeShareId) void revokeShare(revokeShareId)
        }}
      />
      {canManageOps && (
        <>
          <SendNotificationDialog
            open={notifyOpen}
            onOpenChange={setNotifyOpen}
            userId={id}
            userLabel={user?.email ?? id}
          />
          <Dialog open={refreshOpen} onOpenChange={setRefreshOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Refresh Today analysis</DialogTitle>
                <DialogDescription>
                  Requests a manual analysis refresh for this user. The same
                  daily budget and cooldown as the user-facing refresh apply;
                  the result may be queued or current state.
                </DialogDescription>
              </DialogHeader>
              <div className='grid gap-2'>
                <Label htmlFor='analysis-refresh-date'>
                  Date (YYYY-MM-DD, optional)
                </Label>
                <Input
                  id='analysis-refresh-date'
                  value={refreshDate}
                  placeholder='Today in the user’s timezone'
                  onChange={(event) => setRefreshDate(event.target.value)}
                />
              </div>
              <DialogFooter>
                <Button variant='outline' onClick={() => setRefreshOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={refreshing}
                  onClick={() => void refreshAnalysis()}
                >
                  {refreshing ? 'Requesting…' : 'Refresh'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </AdminPage>
  )
}
