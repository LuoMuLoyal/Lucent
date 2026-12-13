import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useList } from '@refinedev/core'
import { RefreshCw, Search } from 'lucide-react'
import { formatAdminCell } from '@/lib/format-admin-value'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { AdminPage } from '@/components/layout/admin-page'

interface AuditLog {
  id: string
  actorUserId: string
  actorEmail: string | null
  action: string
  resourceType: string | null
  resourceId: string | null
  createdAt: string
}

export function AuditLogs() {
  const search = useSearch({ from: '/_authenticated/audit-logs/' })
  const navigate = useNavigate()
  const [action, setAction] = useState(search.action ?? '')
  const [resourceType, setResourceType] = useState(search.resourceType ?? '')
  const [actorUserId, setActorUserId] = useState(search.actorUserId ?? '')
  const [from, setFrom] = useState(search.from ?? '')
  const [to, setTo] = useState(search.to ?? '')

  const filters = [
    ...(search.action
      ? [{ field: 'action', operator: 'eq' as const, value: search.action }]
      : []),
    ...(search.resourceType
      ? [
          {
            field: 'resourceType',
            operator: 'eq' as const,
            value: search.resourceType,
          },
        ]
      : []),
    ...(search.actorUserId
      ? [
          {
            field: 'actorUserId',
            operator: 'eq' as const,
            value: search.actorUserId,
          },
        ]
      : []),
    ...(search.from
      ? [{ field: 'from', operator: 'eq' as const, value: search.from }]
      : []),
    ...(search.to
      ? [{ field: 'to', operator: 'eq' as const, value: search.to }]
      : []),
  ]

  const { result, query } = useList<AuditLog>({
    resource: 'audit-logs',
    pagination: { currentPage: search.page ?? 1, pageSize: 50 },
    filters,
    queryOptions: { retry: false },
  })
  const logs = result.data ?? []

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void navigate({
      to: '/audit-logs',
      search: {
        action: action.trim() || undefined,
        resourceType: resourceType.trim() || undefined,
        actorUserId: actorUserId.trim() || undefined,
        from: from.trim() || undefined,
        to: to.trim() || undefined,
        page: 1,
      },
    })
  }

  return (
    <AdminPage
      title='Audit logs'
      description='Recent privileged administration actions'
      actions={
        <Button variant='outline' onClick={() => void query.refetch()}>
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
              <label className='text-sm font-medium' htmlFor='audit-action'>
                Action
              </label>
              <Input
                id='audit-action'
                value={action}
                maxLength={100}
                placeholder='admin.connectors.update'
                onChange={(event) => setAction(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label
                className='text-sm font-medium'
                htmlFor='audit-resource-type'
              >
                Resource type
              </label>
              <Input
                id='audit-resource-type'
                value={resourceType}
                maxLength={100}
                placeholder='user_connector'
                onChange={(event) => setResourceType(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='audit-actor'>
                Actor user ID
              </label>
              <Input
                id='audit-actor'
                value={actorUserId}
                maxLength={36}
                placeholder='UUID'
                onChange={(event) => setActorUserId(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='audit-from'>
                From (ISO)
              </label>
              <Input
                id='audit-from'
                value={from}
                placeholder='2026-12-01T00:00:00.000Z'
                onChange={(event) => setFrom(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='audit-to'>
                To (ISO)
              </label>
              <Input
                id='audit-to'
                value={to}
                placeholder='2026-12-13T23:59:59.000Z'
                onChange={(event) => setTo(event.target.value)}
              />
            </div>
            <Button type='submit'>
              <Search />
              Apply
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className='p-0'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Resource</TableHead>
                <TableHead>Resource ID</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className='h-20'>
                    <Skeleton className='mx-auto h-5 w-2/3' />
                  </TableCell>
                </TableRow>
              ) : query.isError ? (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className='h-20 text-center text-destructive'
                  >
                    Unable to load audit logs.
                  </TableCell>
                </TableRow>
              ) : logs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className='h-20 text-center text-muted-foreground'
                  >
                    No audit events found.
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className='whitespace-nowrap'>
                      {new Date(log.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      {log.actorEmail ? (
                        <Link
                          to='/users/$id'
                          params={{ id: log.actorUserId }}
                          className='hover:underline'
                        >
                          {log.actorEmail}
                        </Link>
                      ) : (
                        formatAdminCell(log.actorUserId)
                      )}
                    </TableCell>
                    <TableCell className='font-medium'>{log.action}</TableCell>
                    <TableCell>{log.resourceType ?? '—'}</TableCell>
                    <TableCell>{formatAdminCell(log.resourceId)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </AdminPage>
  )
}
