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

interface SkillSummary {
  id: string
  userId: string
  userEmail: string | null
  slug: string
  name: string
  description: string
  bodyChars: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

interface SkillList {
  items: SkillSummary[]
  total: number
  page: number
  limit: number
}

export function Skills() {
  const search = useSearch({ from: '/_authenticated/skills/' })
  const navigate = useNavigate()
  const canWrite = useAuthStore((state) =>
    (state.auth.user?.permissions ?? []).includes('ops:write')
  )
  const [query, setQuery] = useState(search.q ?? '')
  const [enabled, setEnabled] = useState<string>(search.enabled ?? 'all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SkillSummary | null>(null)

  const { result, query: listQuery } = useCustom<SkillList>({
    url: '/admin/skills',
    method: 'get',
    config: {
      query: {
        page: search.page ?? 1,
        limit: PAGE_SIZE,
        q: search.q || undefined,
        userId: search.userId || undefined,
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
    const nextEnabled =
      enabled === 'true' || enabled === 'false' ? enabled : undefined
    void navigate({
      to: '/skills',
      search: {
        q: query.trim() || undefined,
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
      title='Skills'
      description='User-installed assistant skills (prompt body omitted)'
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
              <label className='text-sm font-medium' htmlFor='skill-q'>
                Search
              </label>
              <Input
                id='skill-q'
                value={query}
                maxLength={120}
                placeholder='Slug, name, email'
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className='grid gap-1.5'>
              <label className='text-sm font-medium' htmlFor='skill-enabled'>
                Enabled
              </label>
              <Select value={enabled} onValueChange={setEnabled}>
                <SelectTrigger id='skill-enabled' className='w-32'>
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
              <TableHead>Description</TableHead>
              <TableHead>Body</TableHead>
              <TableHead>Enabled</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className='w-36' />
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
                  Unable to load skills.
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className='h-24 text-center text-muted-foreground'
                >
                  No skills found.
                </TableCell>
              </TableRow>
            ) : (
              items.map((skill) => (
                <TableRow key={skill.id}>
                  <TableCell>
                    {skill.userEmail ? (
                      <Link
                        to='/users/$id'
                        params={{ id: skill.userId }}
                        className='hover:underline'
                      >
                        {skill.userEmail}
                      </Link>
                    ) : (
                      formatAdminCell(skill.userId)
                    )}
                  </TableCell>
                  <TableCell className='font-mono text-xs'>
                    {skill.slug}
                  </TableCell>
                  <TableCell>{skill.name}</TableCell>
                  <TableCell className='max-w-64 truncate'>
                    {skill.description}
                  </TableCell>
                  <TableCell className='text-xs tabular-nums'>
                    {skill.bodyChars.toLocaleString()} chars
                  </TableCell>
                  <TableCell>
                    <Badge variant={skill.enabled ? 'secondary' : 'outline'}>
                      {skill.enabled ? 'Yes' : 'No'}
                    </Badge>
                  </TableCell>
                  <TableCell className='text-xs whitespace-nowrap'>
                    {new Date(skill.updatedAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    {canWrite ? (
                      <div className='flex justify-end gap-1'>
                        <Button
                          variant='ghost'
                          size='sm'
                          disabled={busyId === skill.id}
                          onClick={() =>
                            void run(
                              skill.id,
                              () =>
                                api.patch(`/admin/skills/${skill.id}`, {
                                  enabled: !skill.enabled,
                                }),
                              skill.enabled ? 'Skill disabled' : 'Skill enabled'
                            )
                          }
                        >
                          {skill.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label='Delete skill'
                          disabled={busyId === skill.id}
                          onClick={() => setDeleteTarget(skill)}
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
          {total.toLocaleString()} skills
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
                  to: '/skills',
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
                  to: '/skills',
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
        title='Delete this skill?'
        desc={
          deleteTarget
            ? `${deleteTarget.slug} for ${deleteTarget.userEmail ?? deleteTarget.userId} will be removed.`
            : 'Skill will be removed.'
        }
        destructive
        confirmText='Delete'
        isLoading={busyId !== null}
        handleConfirm={() => {
          if (!deleteTarget) return
          void run(
            deleteTarget.id,
            async () => {
              await api.delete(`/admin/skills/${deleteTarget.id}`)
              setDeleteTarget(null)
            },
            'Skill deleted'
          )
        }}
      />
    </AdminPage>
  )
}
