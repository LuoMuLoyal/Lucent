import { useMemo, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCustom, useList } from '@refinedev/core'
import { BellPlus, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Pagination as ShadcnPagination,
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
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { AdminPage } from '@/components/layout/admin-page'

const PAGE_SIZE = 25
const MAX_RECIPIENTS = 100
const STATUSES = [
  'sent',
  'failed',
  'not_configured',
  'skipped',
  'pending',
] as const

type DeliveryStatus = (typeof STATUSES)[number]

interface Delivery {
  id: string
  batchId: string
  userId: string
  userEmail: string | null
  title: string
  notificationId: string | null
  status: DeliveryStatus
  errorMessage: string | null
  attempts: number
  lastAttemptAt: string
  createdAt: string
}

interface Recipient {
  id: string
  email: string
  nickname: string | null
  status: string
}

interface RecipientList {
  items: Recipient[]
  total: number
  page: number
  limit: number
}

interface SendOutcome {
  userId: string
  notificationId: string | null
  inApp: 'created' | 'failed'
  push: 'skipped' | 'sent' | 'not_configured' | 'failed'
  error: string | null
}

interface SendResponse {
  sentAt: string
  results: SendOutcome[]
}

function statusBadgeVariant(
  status: DeliveryStatus
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'sent') return 'secondary'
  if (status === 'failed') return 'destructive'
  return 'outline'
}

/**
 * Admin notification console: send one system announcement to a selected or
 * filtered recipient set, and inspect the per-recipient push delivery ledger.
 *
 * Recipients are resolved through the admin users list (max 100 per request);
 * the backend re-checks existence and de-duplication.
 */
export function Notifications() {
  const search = useSearch({ from: '/_authenticated/notifications/' })
  const navigate = useNavigate()
  const permissions = useAuthStore(
    (state) => state.auth.user?.permissions ?? []
  )
  const canWrite = permissions.includes('ops:write')

  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [action, setAction] = useState('')
  const [push, setPush] = useState(true)
  const [sending, setSending] = useState(false)
  const [outcomes, setOutcomes] = useState<SendOutcome[] | null>(null)

  const [recipientQuery, setRecipientQuery] = useState('')
  const [recipientStatus, setRecipientStatus] = useState<
    'active' | 'suspended' | 'all'
  >('active')
  const [recipientPage, setRecipientPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selectAllFiltered, setSelectAllFiltered] = useState(false)

  const [retryTarget, setRetryTarget] = useState<Delivery | null>(null)
  const [retrying, setRetrying] = useState(false)

  const recipientsQuery = useList<Recipient>({
    resource: 'users',
    pagination: { currentPage: recipientPage, pageSize: 50 },
    filters: [
      ...(recipientQuery.trim()
        ? [
            {
              field: 'q',
              operator: 'contains' as const,
              value: recipientQuery.trim(),
            },
          ]
        : []),
      ...(recipientStatus === 'all'
        ? []
        : [
            {
              field: 'status',
              operator: 'eq' as const,
              value: recipientStatus,
            },
          ]),
    ],
    queryOptions: { retry: false, enabled: canWrite },
  })
  const recipients = recipientsQuery.result.data ?? []
  const recipientTotal = recipientsQuery.result.total ?? recipients.length
  const recipientPageCount = Math.max(1, Math.ceil(recipientTotal / 50))

  const deliveryPage = search.page ?? 1
  const { result: deliveriesResult, query: deliveriesQuery } = useCustom<{
    items: Delivery[]
    total: number
  }>({
    url: '/admin/notifications/push-deliveries',
    method: 'get',
    config: {
      query: {
        page: deliveryPage,
        limit: PAGE_SIZE,
        status: search.status || undefined,
      },
    },
    queryOptions: { retry: false },
  })
  const deliveries = deliveriesResult.data?.items ?? []
  const deliveryTotal = deliveriesResult.data?.total ?? deliveries.length
  const deliveriesLoading = deliveriesQuery.isLoading
  const deliveriesError = deliveriesQuery.isError
  const deliveryPageCount = Math.max(1, Math.ceil(deliveryTotal / PAGE_SIZE))
  const loadDeliveries = () => deliveriesQuery.refetch()
  const selectedUsers = useMemo(() => new Set(selected), [selected])

  const toggleRecipient = (id: string, checked: boolean) => {
    setSelectAllFiltered(false)
    setSelected((current) => {
      const next = new Set(current)
      if (checked) {
        if (next.size >= MAX_RECIPIENTS) {
          toast.error(`At most ${MAX_RECIPIENTS} recipients per send`)
          return current
        }
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }

  const togglePage = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      for (const user of recipients) {
        if (checked) {
          if (next.size >= MAX_RECIPIENTS) break
          next.add(user.id)
        } else {
          next.delete(user.id)
        }
      }
      return next
    })
  }

  const allOnPageSelected =
    recipients.length > 0 &&
    recipients.every((user) => selectedUsers.has(user.id))

  const resolveRecipientIds = async (): Promise<string[]> => {
    if (!selectAllFiltered) return Array.from(selected)
    const { data } = await api.get<RecipientList>('/admin/users', {
      params: {
        page: 1,
        limit: MAX_RECIPIENTS,
        q: recipientQuery.trim() || undefined,
        status: recipientStatus === 'all' ? undefined : recipientStatus,
      },
    })
    return data.items.map((user) => user.id)
  }

  const send = async () => {
    setSending(true)
    setOutcomes(null)
    try {
      const userIds = await resolveRecipientIds()
      if (userIds.length === 0) {
        toast.error('Select at least one recipient')
        return
      }
      if (userIds.length > MAX_RECIPIENTS) {
        toast.error(
          `The selected filter matches ${userIds.length} users; narrow it to at most ${MAX_RECIPIENTS}`
        )
        return
      }
      const { data } = await api.post<SendResponse>(
        '/admin/notifications/send',
        {
          userIds,
          title: title.trim(),
          content: content.trim(),
          action: action.trim() || undefined,
          push,
        }
      )
      setOutcomes(data.results)
      const created = data.results.filter(
        (item) => item.inApp === 'created'
      ).length
      const pushed = data.results.filter((item) => item.push === 'sent').length
      toast.success(
        `Created ${created} in-app notifications; push sent to ${pushed}`
      )
      await loadDeliveries()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setSending(false)
    }
  }

  const retryDelivery = async () => {
    if (!retryTarget) return
    setRetrying(true)
    try {
      const { data } = await api.post<{ status: string; attempts: number }>(
        `/admin/notifications/push-deliveries/${retryTarget.id}/retry`
      )
      toast.success(`Push retry finished: ${data.status}`)
      await loadDeliveries()
      setRetryTarget(null)
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setRetrying(false)
    }
  }

  return (
    <AdminPage
      title='Notifications'
      description='Send system announcements and inspect push delivery outcomes'
      actions={
        <Button variant='outline' onClick={() => void loadDeliveries()}>
          <RefreshCw />
          Refresh deliveries
        </Button>
      }
    >
      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className='text-base'>Send notification</CardTitle>
          </CardHeader>
          <CardContent className='grid gap-4'>
            {outcomes && (
              <Alert>
                <AlertTitle>
                  Outcomes: {outcomes.length} recipient
                  {outcomes.length === 1 ? '' : 's'}
                </AlertTitle>
                <AlertDescription>
                  in-app created{' '}
                  {outcomes.filter((item) => item.inApp === 'created').length} ·
                  push sent{' '}
                  {outcomes.filter((item) => item.push === 'sent').length}, not
                  configured{' '}
                  {
                    outcomes.filter((item) => item.push === 'not_configured')
                      .length
                  }
                  , failed{' '}
                  {outcomes.filter((item) => item.push === 'failed').length}
                </AlertDescription>
              </Alert>
            )}
            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5'>
                <Label htmlFor='notification-title'>Title</Label>
                <Input
                  id='notification-title'
                  value={title}
                  maxLength={120}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div className='grid gap-1.5'>
                <Label htmlFor='notification-action'>
                  Action route (optional)
                </Label>
                <Input
                  id='notification-action'
                  value={action}
                  maxLength={200}
                  placeholder='/settings/notifications'
                  onChange={(event) => setAction(event.target.value)}
                />
              </div>
            </div>
            <div className='grid gap-1.5'>
              <Label htmlFor='notification-content'>Content</Label>
              <Textarea
                id='notification-content'
                value={content}
                maxLength={2000}
                rows={3}
                onChange={(event) => setContent(event.target.value)}
              />
            </div>
            <div className='flex items-center gap-2'>
              <Switch
                id='notification-push'
                checked={push}
                onCheckedChange={setPush}
              />
              <Label htmlFor='notification-push'>
                Also send a mobile push (JPush)
              </Label>
            </div>

            <div className='grid gap-3 rounded-md border p-3'>
              <div className='flex flex-wrap items-end gap-3'>
                <div className='grid gap-1.5'>
                  <Label htmlFor='recipient-query'>Recipients</Label>
                  <Input
                    id='recipient-query'
                    value={recipientQuery}
                    placeholder='Email or nickname'
                    onChange={(event) => setRecipientQuery(event.target.value)}
                    className='w-64'
                  />
                </div>
                <div className='grid gap-1.5'>
                  <Label htmlFor='recipient-status'>Account status</Label>
                  <Select
                    value={recipientStatus}
                    onValueChange={(value) => {
                      setRecipientStatus(
                        value === 'suspended'
                          ? 'suspended'
                          : value === 'all'
                            ? 'all'
                            : 'active'
                      )
                      setRecipientPage(1)
                    }}
                  >
                    <SelectTrigger id='recipient-status' className='w-36'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='active'>Active</SelectItem>
                      <SelectItem value='suspended'>Suspended</SelectItem>
                      <SelectItem value='all'>Not deleted</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => void recipientsQuery.query.refetch()}
                >
                  <Search />
                  Load recipients
                </Button>
                <div className='ml-auto flex items-center gap-2'>
                  <Switch
                    id='select-all-filtered'
                    checked={selectAllFiltered}
                    onCheckedChange={setSelectAllFiltered}
                  />
                  <Label htmlFor='select-all-filtered'>
                    All matching this filter (max {MAX_RECIPIENTS})
                  </Label>
                </div>
              </div>
              <p className='text-xs text-muted-foreground'>
                Selected {selected.size}
                {selectAllFiltered ? ' + all matching the filter' : ''} · page{' '}
                {recipientPage} of {recipientPageCount} ·{' '}
                {recipientTotal.toLocaleString()} accounts
              </p>
              <div className='max-h-64 overflow-y-auto rounded-md border'>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className='w-10'>
                        <Checkbox
                          aria-label='Select page'
                          checked={allOnPageSelected}
                          onCheckedChange={(checked) =>
                            togglePage(checked === true)
                          }
                        />
                      </TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recipientsQuery.query.isLoading ? (
                      <TableRow>
                        <TableCell colSpan={4} className='h-16'>
                          <Skeleton className='mx-auto h-4 w-2/3' />
                        </TableCell>
                      </TableRow>
                    ) : recipients.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className='h-16 text-center text-muted-foreground'
                        >
                          No recipients match the filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      recipients.map((user) => (
                        <TableRow key={user.id}>
                          <TableCell>
                            <Checkbox
                              aria-label={`Select ${user.email}`}
                              checked={selectedUsers.has(user.id)}
                              onCheckedChange={(checked) =>
                                toggleRecipient(user.id, checked === true)
                              }
                            />
                          </TableCell>
                          <TableCell>{user.email}</TableCell>
                          <TableCell>{user.nickname ?? '—'}</TableCell>
                          <TableCell>{user.status}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <ShadcnPagination className='justify-between'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={recipientPage <= 1}
                  onClick={() =>
                    setRecipientPage((page) => Math.max(1, page - 1))
                  }
                >
                  Previous
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={recipientPage >= recipientPageCount}
                  onClick={() => setRecipientPage((page) => page + 1)}
                >
                  Next
                </Button>
              </ShadcnPagination>
            </div>

            <div className='flex justify-end gap-2'>
              <Button
                variant='outline'
                type='button'
                onClick={() => {
                  setOutcomes(null)
                  setSelected(new Set())
                  setSelectAllFiltered(false)
                }}
              >
                Clear selection
              </Button>
              <Button
                type='button'
                disabled={
                  sending || title.trim() === '' || content.trim() === ''
                }
                onClick={() => void send()}
              >
                <BellPlus />
                {sending
                  ? 'Sending…'
                  : `Send${selected.size > 0 ? ` to ${selected.size}` : ''}`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-2 space-y-0'>
          <CardTitle className='text-base'>Push deliveries</CardTitle>
          <div className='flex items-center gap-2'>
            <Label htmlFor='delivery-status'>Status</Label>
            <Select
              value={search.status ?? 'all'}
              onValueChange={(value) => {
                void navigate({
                  to: '/notifications',
                  search: {
                    status:
                      value === 'all' ? undefined : (value as DeliveryStatus),
                    page: 1,
                  },
                })
              }}
            >
              <SelectTrigger id='delivery-status' className='w-40'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>All</SelectItem>
                {STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className='p-0'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Recipient</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Last attempt</TableHead>
                <TableHead>Error</TableHead>
                <TableHead className='w-20' />
              </TableRow>
            </TableHeader>
            <TableBody>
              {deliveriesLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className='h-20'>
                    <Skeleton className='mx-auto h-5 w-2/3' />
                  </TableCell>
                </TableRow>
              ) : deliveriesError ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className='h-20 text-center text-destructive'
                  >
                    Unable to load push deliveries.
                  </TableCell>
                </TableRow>
              ) : deliveries.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className='h-20 text-center text-muted-foreground'
                  >
                    No push deliveries found.
                  </TableCell>
                </TableRow>
              ) : (
                deliveries.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell className='max-w-56 truncate font-medium'>
                      {delivery.title}
                    </TableCell>
                    <TableCell>
                      {delivery.userEmail ?? delivery.userId}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(delivery.status)}>
                        {delivery.status}
                      </Badge>
                    </TableCell>
                    <TableCell className='tabular-nums'>
                      {delivery.attempts}
                    </TableCell>
                    <TableCell className='text-xs whitespace-nowrap'>
                      {new Date(delivery.lastAttemptAt).toLocaleString()}
                    </TableCell>
                    <TableCell className='max-w-64 truncate text-xs text-muted-foreground'>
                      {delivery.errorMessage ?? '—'}
                    </TableCell>
                    <TableCell>
                      {canWrite && delivery.status === 'failed' ? (
                        <Button
                          variant='ghost'
                          size='sm'
                          onClick={() => setRetryTarget(delivery)}
                        >
                          <RotateCcw />
                          Retry
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <div className='flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground'>
            <span>
              Page {Math.min(deliveryPage, deliveryPageCount)} of{' '}
              {deliveryPageCount} · {deliveryTotal.toLocaleString()} deliveries
            </span>
            <ShadcnPagination className='mx-0 w-auto'>
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    href='#'
                    aria-disabled={deliveryPage <= 1}
                    className={
                      deliveryPage <= 1 ? 'pointer-events-none opacity-50' : ''
                    }
                    onClick={(event) => {
                      event.preventDefault()
                      if (deliveryPage <= 1) return
                      void navigate({
                        to: '/notifications',
                        search: { ...search, page: deliveryPage - 1 },
                      })
                    }}
                  />
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext
                    href='#'
                    aria-disabled={deliveryPage >= deliveryPageCount}
                    className={
                      deliveryPage >= deliveryPageCount
                        ? 'pointer-events-none opacity-50'
                        : ''
                    }
                    onClick={(event) => {
                      event.preventDefault()
                      if (deliveryPage >= deliveryPageCount) return
                      void navigate({
                        to: '/notifications',
                        search: { ...search, page: deliveryPage + 1 },
                      })
                    }}
                  />
                </PaginationItem>
              </PaginationContent>
            </ShadcnPagination>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={retryTarget !== null}
        onOpenChange={(open) => !open && setRetryTarget(null)}
        title='Retry push delivery?'
        desc={
          retryTarget
            ? `Retries only the JPush push for ${retryTarget.userEmail ?? retryTarget.userId}; no new in-app notification is created.`
            : ''
        }
        confirmText='Retry'
        isLoading={retrying}
        handleConfirm={() => void retryDelivery()}
      />
    </AdminPage>
  )
}
