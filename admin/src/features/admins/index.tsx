import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useCustom } from '@refinedev/core'
import { RefreshCw, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { useAuthStore } from '@/stores/auth-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { AdminPage } from '@/components/layout/admin-page'

const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN', 'EDITOR', 'VIEWER'] as const

interface AdminGrant {
  userId: string
  email: string
  nickname: string | null
  userStatus: string
  role: string
  createdAt: string
  updatedAt: string
}

interface AdminGrantList {
  items: AdminGrant[]
  total: number
}

export function Admins() {
  const selfId = useAuthStore((state) => state.auth.user?.id)
  const [busy, setBusy] = useState(false)
  const [editTarget, setEditTarget] = useState<AdminGrant | null>(null)
  const [roleDraft, setRoleDraft] = useState<string>('ADMIN')
  const [revokeTarget, setRevokeTarget] = useState<AdminGrant | null>(null)

  const { result, query } = useCustom<AdminGrantList>({
    url: '/admin/admins',
    method: 'get',
    queryOptions: { retry: false },
  })
  const grants = result.data?.items ?? []

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    try {
      await action()
      toast.success(success)
      await query.refetch()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminPage
      title='Administrators'
      description='Role grants for the Lucent management console (`admin:manage`)'
      actions={
        <Button variant='outline' onClick={() => void query.refetch()}>
          <RefreshCw />
          Refresh
        </Button>
      }
    >
      <div className='overflow-hidden rounded-md border'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Account</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className='w-40' />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading ? (
              <TableRow>
                <TableCell colSpan={6} className='h-24'>
                  <Skeleton className='mx-auto h-5 w-2/3' />
                </TableCell>
              </TableRow>
            ) : query.isError ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className='h-24 text-center text-destructive'
                >
                  Unable to load administrator grants.
                </TableCell>
              </TableRow>
            ) : grants.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className='h-24 text-center text-muted-foreground'
                >
                  No administrator grants.
                </TableCell>
              </TableRow>
            ) : (
              grants.map((grant) => (
                <TableRow key={grant.userId}>
                  <TableCell className='font-medium'>
                    <Link
                      to='/users/$id'
                      params={{ id: grant.userId }}
                      className='hover:underline'
                    >
                      {grant.email}
                    </Link>
                  </TableCell>
                  <TableCell>{grant.nickname ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant='secondary'>{grant.role}</Badge>
                  </TableCell>
                  <TableCell>{grant.userStatus}</TableCell>
                  <TableCell>
                    {new Date(grant.updatedAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <div className='flex justify-end gap-1'>
                      <Button
                        variant='ghost'
                        size='sm'
                        disabled={busy || grant.userId === selfId}
                        onClick={() => {
                          setEditTarget(grant)
                          setRoleDraft(grant.role)
                        }}
                      >
                        <Shield />
                        Change
                      </Button>
                      <Button
                        variant='ghost'
                        size='sm'
                        disabled={busy || grant.userId === selfId}
                        onClick={() => setRevokeTarget(grant)}
                      >
                        Revoke
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <p className='text-xs text-muted-foreground'>
        Grant or change roles from a user detail page. You cannot edit your own
        grant here.
      </p>

      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => !open && setEditTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change administrator role</DialogTitle>
            <DialogDescription>{editTarget?.email}</DialogDescription>
          </DialogHeader>
          <div className='grid gap-2'>
            <Label htmlFor='grant-role'>Role</Label>
            <Select value={roleDraft} onValueChange={setRoleDraft}>
              <SelectTrigger id='grant-role'>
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
            <Button variant='outline' onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy || !editTarget}
              onClick={() => {
                if (!editTarget) return
                void run(async () => {
                  await api.put(`/admin/admins/${editTarget.userId}`, {
                    role: roleDraft,
                  })
                  setEditTarget(null)
                }, 'Role updated')
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title='Revoke administrator grant?'
        desc={
          revokeTarget
            ? `${revokeTarget.email} will lose console access.`
            : 'This administrator will lose console access.'
        }
        destructive
        confirmText='Revoke'
        isLoading={busy}
        handleConfirm={() => {
          if (!revokeTarget) return
          void run(async () => {
            await api.delete(`/admin/admins/${revokeTarget.userId}`)
            setRevokeTarget(null)
          }, 'Administrator grant removed')
        }}
      />
    </AdminPage>
  )
}
