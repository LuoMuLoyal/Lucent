import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useCustom } from '@refinedev/core'
import { RefreshCw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { formatAdminCell } from '@/lib/format-admin-value'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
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

const PAGE_SIZE = 25

interface ShareSummary {
  id: string
  userId: string
  userEmail: string | null
  eventId: string | null
  expiresAt: string
  revokedAt: string | null
  accessCount: number
  createdAt: string
  status: 'active' | 'revoked' | 'expired'
}

interface ShareList {
  items: ShareSummary[]
  total: number
  page: number
  limit: number
}

function statusBadge(status: ShareSummary['status']) {
  if (status === 'active') return <Badge variant='secondary'>active</Badge>
  if (status === 'revoked') return <Badge variant='destructive'>revoked</Badge>
  return <Badge variant='outline'>expired</Badge>
}

export function Shares() {
  const search = useSearch({ from: '/_authenticated/shares/' })
  const navigate = useNavigate()
  const canWrite = useAuthStore((state) =>
    (state.auth.user?.permissions ?? []).includes('users:write')
  )
  const [userId, setUserId] = useState(search.userId ?? '')
  const [status, setStatus] = useState<string>(search.status ?? 'all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ShareSummary | null>(null)

  const { result, query: listQuery } = useCustom<ShareList>({
    url: '/admin/shares/clinic-summary',
    method: 'get',
    config: {
      query: {
        page: search.page ?? 1,
        limit: PAGE_SIZE,
        userId: search.userId || undefined,
        status: search.status || 'all',
      },
    },
    queryOptions: { retry: false },
  })
  const items = result.data?.items ?? []
  const total = result.data?.total ?? 0
  const page = search.page ?? 1
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextStatus =
      status === 'active' ||
      status === 'revoked' ||
      status === 'expired' ||
      status === 'all'
        ? status
        : 'all'
    void navigate({
      to: '/shares',
      search: {
        userId: userId.trim() || undefined,
        status: nextStatus === 'all' ? undefined : nextStatus,
        page: 1,
      },
    })
  }

  const revoke = async (share: ShareSummary) => {
    setBusyId(share.id)
    try {
      await api.delete(`/admin/users/${share.userId}/shares/${share.id}`)
      toast.success('Share revoked')
      await listQuery.refetch()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusyId(null)
      setRevokeTarget(null)
    }
  }

  return (
    <AdminPage
      title='Clinic-summary shares'
      description='Share links across accounts (token hashes never listed)'
      actions={
        <Button variant='outline' onClick={() => void listQuery.refetch()}>
          <RefreshCw />
          Refresh
        </Button>
      }
    >
      <Card>
        <CardContent className='py-4'>
          <form
            className='flex flex-wrap items-end gap-3'
            onSubmit={applyFilters}
          >
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='share-user-id'>
                User id
              </label>
              <Input
                id='share-user-id'
                value={userId}
                maxLength={36}
                placeholder='UUID (optional)'
                onChange={(event) => setUserId(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='share-status'>
                Status
              </label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger id='share-status' className='w-36'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>All</SelectItem>
                  <SelectItem value='active'>active</SelectItem>
                  <SelectItem value='revoked'>revoked</SelectItem>
                  <SelectItem value='expired'>expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type='submit'>
              <Search />
              Apply
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className='overflow-hidden rounded-md border'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Event</TableHead>
              <TableHead>Accesses</TableHead>
              <TableHead>Expires</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className='w-24' />
            </TableRow>
          </TableHeader>
          <TableBody>
            {listQuery.isLoading ? (
              <TableRow>
                <TableCell colSpan={7} className='h-24'>
                  <Skeleton className='mx-auto h-5 w-2/3' />
                </TableCell>
              </TableRow>
            ) : listQuery.isError ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className='h-24 text-center text-destructive'
                >
                  Unable to load shares.
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className='h-24 text-center text-muted-foreground'
                >
                  No shares found.
                </TableCell>
              </TableRow>
            ) : (
              items.map((share) => (
                <TableRow key={share.id}>
                  <TableCell>
                    {share.userEmail ? (
                      <Link
                        to='/users/$id'
                        params={{ id: share.userId }}
                        className='hover:underline'
                      >
                        {share.userEmail}
                      </Link>
                    ) : (
                      formatAdminCell(share.userId)
                    )}
                  </TableCell>
                  <TableCell>{statusBadge(share.status)}</TableCell>
                  <TableCell className='font-mono text-xs'>
                    {share.eventId ? formatAdminCell(share.eventId) : '—'}
                  </TableCell>
                  <TableCell className='tabular-nums'>
                    {share.accessCount}
                  </TableCell>
                  <TableCell className='text-xs whitespace-nowrap'>
                    {new Date(share.expiresAt).toLocaleString()}
                  </TableCell>
                  <TableCell className='text-xs whitespace-nowrap'>
                    {new Date(share.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    {canWrite && share.status === 'active' ? (
                      <div className='flex justify-end'>
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label='Revoke share'
                          disabled={busyId === share.id}
                          onClick={() => setRevokeTarget(share)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pagination className='justify-between'>
        <p className='text-xs text-muted-foreground'>
          Page {Math.min(page, pageCount)} of {pageCount} ·{' '}
          {total.toLocaleString()} shares
        </p>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              href='#'
              aria-disabled={page <= 1}
              className={page <= 1 ? 'pointer-events-none opacity-50' : ''}
              onClick={(event) => {
                event.preventDefault()
                if (page <= 1) return
                void navigate({
                  to: '/shares',
                  search: { ...search, page: page - 1 },
                })
              }}
            />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext
              href='#'
              aria-disabled={page >= pageCount}
              className={
                page >= pageCount ? 'pointer-events-none opacity-50' : ''
              }
              onClick={(event) => {
                event.preventDefault()
                if (page >= pageCount) return
                void navigate({
                  to: '/shares',
                  search: { ...search, page: page + 1 },
                })
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title='Revoke this share?'
        desc={
          revokeTarget
            ? `Clinic-summary link for ${revokeTarget.userEmail ?? revokeTarget.userId} will stop working.`
            : ''
        }
        confirmText='Revoke'
        destructive
        handleConfirm={() => {
          if (revokeTarget) void revoke(revokeTarget)
        }}
      />
    </AdminPage>
  )
}
