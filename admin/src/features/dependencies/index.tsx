import { useState } from 'react'
import { useCustom } from '@refinedev/core'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { useAuthStore } from '@/stores/auth-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

interface SidecarStatus {
  enabled: boolean
}

interface HealthIndicator {
  status: 'up' | 'down'
  message?: string
  durationMs?: number
}

interface Dependencies {
  lightrag: SidecarStatus
  semantica: SidecarStatus
  mem0: SidecarStatus
  health: {
    status: 'ok' | 'error' | 'shutting_down'
    details: Record<string, HealthIndicator>
  }
  generatedAt: string
}

interface RuntimeSnapshot {
  version: string
  source: string
  revision: string | null
  seq: number
  values: Record<string, unknown>
  promptFingerprints: Record<string, string | null>
  generatedAt: string
}

interface KnowledgeSummary {
  total: number
  byStatus: Record<string, number>
  recent: Array<{
    id: string
    sourceKey: string
    sourceName: string
    status: string
    importedRowCount: number | null
    rejectedRowCount: number | null
    createdAt: string
  }>
}

const sidecars: Array<{
  key: keyof Pick<Dependencies, 'lightrag' | 'semantica' | 'mem0'>
  title: string
  detail: string
}> = [
  {
    key: 'lightrag',
    title: 'LightRAG',
    detail: 'Graph retrieval sidecar behind the assistant (LIGHTRAG_ENABLED).',
  },
  {
    key: 'semantica',
    title: 'Semantica',
    detail: 'Ontology / medicine knowledge sidecar (SEMANTICA_ENABLED).',
  },
  {
    key: 'mem0',
    title: 'Mem0',
    detail: 'Long-term memory sidecar for assistant context (MEM0_ENABLED).',
  },
]

function isDependencyStatus(
  value: Partial<Dependencies>
): value is Dependencies {
  return (
    value.lightrag !== undefined &&
    value.semantica !== undefined &&
    value.mem0 !== undefined &&
    value.health !== undefined &&
    value.generatedAt !== undefined
  )
}

function healthBadgeVariant(
  status: string
): 'secondary' | 'destructive' | 'outline' {
  if (status === 'ok' || status === 'up') return 'secondary'
  if (status === 'error' || status === 'down') return 'destructive'
  return 'outline'
}

export function Dependencies() {
  const canWrite = useAuthStore((state) =>
    (state.auth.user?.permissions ?? []).includes('ops:write')
  )
  const [busy, setBusy] = useState<string | null>(null)

  const { result, query } = useCustom<Partial<Dependencies>>({
    url: '/admin/dependencies',
    method: 'get',
    queryOptions: { retry: false },
  })
  const { result: runtimeResult, query: runtimeQuery } =
    useCustom<Partial<RuntimeSnapshot>>({
      url: '/admin/runtime-config',
      method: 'get',
      queryOptions: { retry: false },
    })
  const { result: importsResult, query: importsQuery } =
    useCustom<Partial<KnowledgeSummary>>({
      url: '/admin/ops/knowledge/imports',
      method: 'get',
      queryOptions: { retry: false },
    })

  const status = isDependencyStatus(result.data) ? result.data : undefined
  const runtime =
    typeof runtimeResult.data?.version === 'string'
      ? (runtimeResult.data as RuntimeSnapshot)
      : undefined
  const imports =
    typeof importsResult.data?.total === 'number'
      ? (importsResult.data as KnowledgeSummary)
      : undefined
  const healthEntries = status
    ? Object.entries(status.health.details).sort(([a], [b]) =>
        a.localeCompare(b)
      )
    : []

  const runOps = async (
    key: string,
    action: () => Promise<unknown>,
    success: string
  ) => {
    setBusy(key)
    try {
      await action()
      toast.success(success)
      await Promise.all([
        query.refetch(),
        runtimeQuery.refetch(),
        importsQuery.refetch(),
      ])
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage
      title='Dependencies'
      description='Sidecar enablement, deep health, and ops controls'
      actions={
        <Button
          variant='outline'
          onClick={() => {
            void query.refetch()
            void runtimeQuery.refetch()
            void importsQuery.refetch()
          }}
        >
          <RefreshCw />
          Refresh
        </Button>
      }
    >
      <div className='grid gap-4 sm:grid-cols-3'>
        {sidecars.map((dependency) => (
          <Card key={dependency.key}>
            <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
              <CardTitle className='text-base'>{dependency.title}</CardTitle>
              {query.isLoading || !status ? (
                <Skeleton className='h-5 w-16' />
              ) : (
                <Badge
                  variant={
                    status[dependency.key].enabled ? 'secondary' : 'destructive'
                  }
                >
                  {status[dependency.key].enabled ? 'Enabled' : 'Disabled'}
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              <p className='text-sm text-muted-foreground'>
                {dependency.detail}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className='flex flex-row items-center justify-between space-y-0'>
          <CardTitle className='text-base'>Deep health</CardTitle>
          {query.isLoading || !status ? (
            <Skeleton className='h-5 w-16' />
          ) : (
            <Badge variant={healthBadgeVariant(status.health.status)}>
              {status.health.status}
            </Badge>
          )}
        </CardHeader>
        <CardContent className='p-0'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Indicator</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.isLoading || !status ? (
                <TableRow>
                  <TableCell colSpan={4} className='h-20'>
                    <Skeleton className='mx-auto h-5 w-2/3' />
                  </TableCell>
                </TableRow>
              ) : healthEntries.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className='h-20 text-center text-muted-foreground'
                  >
                    No health indicators reported.
                  </TableCell>
                </TableRow>
              ) : (
                healthEntries.map(([name, indicator]) => (
                  <TableRow key={name}>
                    <TableCell className='font-medium'>{name}</TableCell>
                    <TableCell>
                      <Badge variant={healthBadgeVariant(indicator.status)}>
                        {indicator.status}
                      </Badge>
                    </TableCell>
                    <TableCell className='tabular-nums text-xs'>
                      {typeof indicator.durationMs === 'number'
                        ? `${indicator.durationMs} ms`
                        : '—'}
                    </TableCell>
                    <TableCell className='max-w-md truncate text-sm text-muted-foreground'>
                      {indicator.message ?? '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className='flex flex-row items-center justify-between space-y-0'>
          <div>
            <CardTitle className='text-base'>Runtime config</CardTitle>
            <p className='text-sm text-muted-foreground'>
              Snapshot version and source · prompts shown as fingerprints only
            </p>
          </div>
          {runtime ? (
            <Badge variant='outline'>
              {runtime.source} · {runtime.version}
            </Badge>
          ) : (
            <Skeleton className='h-5 w-24' />
          )}
        </CardHeader>
        <CardContent className='grid gap-2 text-sm'>
          {runtimeQuery.isError ? (
            <p className='text-destructive'>Unable to load runtime config.</p>
          ) : runtime ? (
            <>
              <p>
                Revision {runtime.revision ?? '—'} · seq {runtime.seq} ·{' '}
                {Object.keys(runtime.values ?? {}).length} non-prompt keys ·{' '}
                {
                  Object.values(runtime.promptFingerprints ?? {}).filter(
                    Boolean
                  ).length
                }{' '}
                prompt overrides
              </p>
              <p className='text-xs text-muted-foreground'>
                Read at{' '}
                {runtime.generatedAt
                  ? new Date(runtime.generatedAt).toLocaleString()
                  : '—'}
              </p>
            </>
          ) : (
            <Skeleton className='h-5 w-2/3' />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className='text-base'>Knowledge imports</CardTitle>
        </CardHeader>
        <CardContent className='grid gap-3'>
          {importsQuery.isError ? (
            <p className='text-sm text-destructive'>
              Unable to load import summary.
            </p>
          ) : !imports ? (
            <Skeleton className='h-5 w-2/3' />
          ) : (
            <>
              <p className='text-sm'>
                {imports.total.toLocaleString()} batches ·{' '}
                {Object.entries(imports.byStatus)
                  .map(([status, count]) => `${status}=${count}`)
                  .join(' · ') || 'no status breakdown'}
              </p>
              <div className='overflow-hidden rounded-md border'>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Source</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Rows</TableHead>
                      <TableHead>Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {imports.recent.slice(0, 8).map((row) => (
                      <TableRow key={row.id}>
                        <TableCell>
                          <div className='grid gap-0.5'>
                            <span className='font-medium'>{row.sourceName}</span>
                            <span className='font-mono text-xs text-muted-foreground'>
                              {row.sourceKey}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>{row.status}</TableCell>
                        <TableCell className='tabular-nums text-xs'>
                          {row.importedRowCount ?? '—'}
                          {row.rejectedRowCount
                            ? ` / ${row.rejectedRowCount} rejected`
                            : ''}
                        </TableCell>
                        <TableCell className='whitespace-nowrap text-xs'>
                          {new Date(row.createdAt).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className='text-base'>Ops actions</CardTitle>
          </CardHeader>
          <CardContent className='flex flex-wrap gap-2'>
            <Button
              variant='outline'
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'retention-dry',
                  () =>
                    api.post('/admin/ops/retention/run', { dryRun: true }),
                  'Retention dry-run finished'
                )
              }
            >
              Retention dry-run
            </Button>
            <Button
              variant='destructive'
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'retention-run',
                  () =>
                    api.post('/admin/ops/retention/run', { dryRun: false }),
                  'Retention run finished'
                )
              }
            >
              Retention run
            </Button>
            <Button
              variant='outline'
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'reindex-qa-dry',
                  () =>
                    api.post('/admin/ops/lightrag/reindex', {
                      workspace: 'qa',
                      dryRun: true,
                    }),
                  'QA reindex dry-run finished'
                )
              }
            >
              QA reindex dry-run
            </Button>
            <Button
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'reindex-qa',
                  () =>
                    api.post('/admin/ops/lightrag/reindex', {
                      workspace: 'qa',
                      reset: true,
                    }),
                  'QA reindex enqueued'
                )
              }
            >
              QA reindex (reset)
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {query.isError && (
        <Card>
          <CardContent className='py-6 text-sm text-destructive'>
            Unable to load dependency status.
          </CardContent>
        </Card>
      )}

      {status && (
        <p className='text-xs text-muted-foreground'>
          Runtime config snapshot plus Terminus deep health ·{' '}
          {new Date(status.generatedAt).toLocaleString()}
        </p>
      )}
    </AdminPage>
  )
}
