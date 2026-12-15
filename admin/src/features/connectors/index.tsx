import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useCustom } from '@refinedev/core'
import { Cable, RefreshCw, Search, Trash2 } from 'lucide-react'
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

interface ConnectorSummary {
  id: string
  userId: string
  userEmail: string | null
  slug: string
  displayName: string
  transport: string
  url: string
  authMode: string
  enabled: boolean
  status: string
  lastError: string | null
  lastProbedAt: string | null
  hasCredential: boolean
  toolCount: number
  createdAt: string
  updatedAt: string
}

interface ConnectorList {
  items: ConnectorSummary[]
  total: number
  page: number
  limit: number
}

function statusBadge(status: string) {
  if (status === 'ready') return <Badge variant='secondary'>ready</Badge>
  if (status === 'needs_auth' || status === 'auth_expired') {
    return <Badge variant='destructive'>{status}</Badge>
  }
  return <Badge variant='outline'>{status}</Badge>
}

export function Connectors() {
  const search = useSearch({ from: '/_authenticated/connectors/' })
  const navigate = useNavigate()
  const canWrite = useAuthStore((state) =>
    (state.auth.user?.permissions ?? []).includes('ops:write')
  )
  const [query, setQuery] = useState(search.q ?? '')
  const [status, setStatus] = useState<string>(search.status ?? 'all')
  const [enabled, setEnabled] = useState<string>(search.enabled ?? 'all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ConnectorSummary | null>(
    null
  )

  const { result, query: listQuery } = useCustom<ConnectorList>({
    url: '/admin/connectors',
    method: 'get',
    config: {
      query: {
        page: search.page ?? 1,
        limit: PAGE_SIZE,
        q: search.q || undefined,
        userId: search.userId || undefined,
        status: search.status || undefined,
        enabled: search.enabled || undefined,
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
      status === 'ready' ||
      status === 'unreachable' ||
      status === 'auth_expired' ||
      status === 'needs_auth'
        ? status
        : undefined
    const nextEnabled =
      enabled === 'true' || enabled === 'false' ? enabled : undefined
    void navigate({
      to: '/connectors',
      search: {
        q: query.trim() || undefined,
        status: nextStatus,
        enabled: nextEnabled,
        userId: search.userId || undefined,
        page: 1,
      },
    })
  }

  const run = async (
    id: string,
    action: () => Promise<void>,
    success: string
  ) => {
    setBusyId(id)
    try {
      await action()
      toast.success(success)
      await listQuery.refetch()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPage
      title='Connectors'
      description='User-installed remote MCP connectors across accounts'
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
              <label className='text-sm font-medium' htmlFor='connector-q'>
                Search
              </label>
              <Input
                id='connector-q'
                value={query}
                maxLength={120}
                placeholder='Slug, name, email, URL'
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='connector-status'>
                Status
              </label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger id='connector-status' className='w-40'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>All</SelectItem>
                  <SelectItem value='ready'>ready</SelectItem>
                  <SelectItem value='unreachable'>unreachable</SelectItem>
                  <SelectItem value='auth_expired'>auth_expired</SelectItem>
                  <SelectItem value='needs_auth'>needs_auth</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className='grid gap-1.5'>
              <label
                className='text-sm font-medium'
                htmlFor='connector-enabled'
              >
                Enabled
              </label>
              <Select value={enabled} onValueChange={setEnabled}>
                <SelectTrigger id='connector-enabled' className='w-32'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>All</SelectItem>
                  <SelectItem value='true'>Yes</SelectItem>
                  <SelectItem value='false'>No</SelectItem>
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
              <TableHead>Slug</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Enabled</TableHead>
              <TableHead>Tools</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className='w-40' />
            </TableRow>
          </TableHeader>
          <TableBody>
            {listQuery.isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className='h-24'>
                  <Skeleton className='mx-auto h-5 w-2/3' />
                </TableCell>
              </TableRow>
            ) : listQuery.isError ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className='h-24 text-center text-destructive'
                >
                  Unable to load connectors.
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className='h-24 text-center text-muted-foreground'
                >
                  No connectors found.
                </TableCell>
              </TableRow>
            ) : (
              items.map((connector) => (
                <TableRow key={connector.id}>
                  <TableCell>
                    {connector.userEmail ? (
                      <Link
                        to='/users/$id'
                        params={{ id: connector.userId }}
                        className='hover:underline'
                      >
                        {connector.userEmail}
                      </Link>
                    ) : (
                      formatAdminCell(connector.userId)
                    )}
                  </TableCell>
                  <TableCell className='font-mono text-xs'>
                    {connector.slug}
                  </TableCell>
                  <TableCell>
                    <div className='grid gap-0.5'>
                      <span>{connector.displayName}</span>
                      <span className='max-w-56 truncate text-xs text-muted-foreground'>
                        {connector.url}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className='grid gap-1'>
                      {statusBadge(connector.status)}
                      {connector.lastError && (
                        <span className='max-w-48 truncate text-xs text-destructive'>
                          {connector.lastError}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{connector.enabled ? 'Yes' : 'No'}</TableCell>
                  <TableCell className='tabular-nums'>
                    {connector.toolCount}
                    {connector.hasCredential ? ' · cred' : ''}
                  </TableCell>
                  <TableCell className='text-xs whitespace-nowrap'>
                    {new Date(connector.updatedAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    {canWrite ? (
                      <div className='flex justify-end gap-1'>
                        <Button
                          variant='ghost'
                          size='sm'
                          disabled={busyId === connector.id}
                          onClick={() =>
                            void run(
                              connector.id,
                              () =>
                                api.patch(`/admin/connectors/${connector.id}`, {
                                  enabled: !connector.enabled,
                                }),
                              connector.enabled
                                ? 'Connector disabled'
                                : 'Connector enabled'
                            )
                          }
                        >
                          {connector.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label='Probe connector'
                          disabled={busyId === connector.id}
                          onClick={() =>
                            void run(
                              connector.id,
                              () =>
                                api.post(
                                  `/admin/connectors/${connector.id}/probe`
                                ),
                              'Probe finished'
                            )
                          }
                        >
                          <Cable />
                        </Button>
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label='Delete connector'
                          disabled={busyId === connector.id}
                          onClick={() => setDeleteTarget(connector)}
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
          {total.toLocaleString()} connectors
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
                  to: '/connectors',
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
                  to: '/connectors',
                  search: { ...search, page: page + 1 },
                })
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title='Delete this connector?'
        desc={
          deleteTarget
            ? `${deleteTarget.slug} for ${deleteTarget.userEmail ?? deleteTarget.userId} will be removed.`
            : 'Connector will be removed.'
        }
        destructive
        confirmText='Delete'
        isLoading={busyId !== null}
        handleConfirm={() => {
          if (!deleteTarget) return
          void run(
            deleteTarget.id,
            async () => {
              await api.delete(`/admin/connectors/${deleteTarget.id}`)
              setDeleteTarget(null)
            },
            'Connector deleted'
          )
        }}
      />
    </AdminPage>
  )
}
