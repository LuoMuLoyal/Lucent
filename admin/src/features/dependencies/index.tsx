import { useState } from 'react'
import { useCustom } from '@refinedev/core'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

type CapabilityRuntimeStatus = 'active' | 'inactive' | 'degraded' | 'blocked'

interface CapabilityPosture {
  status: CapabilityRuntimeStatus
  operatorMessage: string
  userMessage: string | null
  enableHint: string | null
}

interface SidecarStatus extends CapabilityPosture {
  enabled: boolean
}

interface CapabilityDeclaration extends CapabilityPosture {
  id: string
  kind: 'toggle' | 'choice'
  label: string
  envKey: string
  declared: boolean | string
  note?: string
  composeProfile?: string
  nestModule?: string
}

interface HealthIndicator {
  status: 'up' | 'down'
  message?: string
  durationMs?: number
}

interface PostgresExtensionRow {
  name: 'vector' | 'pg_trgm' | 'zhparser'
  present: boolean
  role: string
}

interface PostgresExtensionsStatus extends CapabilityPosture {
  extensions: PostgresExtensionRow[]
}

interface Dependencies {
  lightrag: SidecarStatus
  semantica: SidecarStatus
  mem0: SidecarStatus
  postgresExtensions: PostgresExtensionsStatus
  capabilities: CapabilityDeclaration[]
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
}> = [
  { key: 'lightrag', title: 'LightRAG' },
  { key: 'semantica', title: 'Semantica' },
  { key: 'mem0', title: 'Mem0' },
]

function isDependencyStatus(
  value: Partial<Dependencies>
): value is Dependencies {
  return (
    value.lightrag !== undefined &&
    value.semantica !== undefined &&
    value.mem0 !== undefined &&
    value.postgresExtensions !== undefined &&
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

function postureBadgeVariant(
  status: CapabilityRuntimeStatus
): 'secondary' | 'destructive' | 'outline' {
  if (status === 'active') return 'secondary'
  if (status === 'degraded') return 'outline'
  return 'destructive'
}

export function Dependencies() {
  const canWrite = useAuthStore((state) =>
    (state.auth.user?.permissions ?? []).includes('ops:write')
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [leafletLimit, setLeafletLimit] = useState('')

  const { result, query } = useCustom<Partial<Dependencies>>({
    url: '/admin/dependencies',
    method: 'get',
    queryOptions: { retry: false },
  })
  const { result: runtimeResult, query: runtimeQuery } = useCustom<
    Partial<RuntimeSnapshot>
  >({
    url: '/admin/runtime-config',
    method: 'get',
    queryOptions: { retry: false },
  })
  const { result: importsResult, query: importsQuery } = useCustom<
    Partial<KnowledgeSummary>
  >({
    url: '/admin/ops/knowledge/imports',
    method: 'get',
    queryOptions: { retry: false },
  })

  const status = isDependencyStatus(result.data) ? result.data : undefined
  const capabilities = status?.capabilities ?? []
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
        {sidecars.map((dependency) => {
          const sidecar = status?.[dependency.key]
          return (
            <Card key={dependency.key}>
              <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
                <CardTitle className='text-base'>{dependency.title}</CardTitle>
                {query.isLoading || !sidecar ? (
                  <Skeleton className='h-5 w-16' />
                ) : (
                  <Badge variant={postureBadgeVariant(sidecar.status)}>
                    {sidecar.status}
                  </Badge>
                )}
              </CardHeader>
              <CardContent className='space-y-2'>
                {query.isLoading || !sidecar ? (
                  <Skeleton className='h-12 w-full' />
                ) : (
                  <>
                    <p className='text-sm'>{sidecar.operatorMessage}</p>
                    {sidecar.userMessage ? (
                      <p className='text-sm text-muted-foreground'>
                        User: {sidecar.userMessage}
                      </p>
                    ) : null}
                    {sidecar.enableHint ? (
                      <p className='font-mono text-xs text-muted-foreground'>
                        {sidecar.enableHint}
                      </p>
                    ) : null}
                  </>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card>
        <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
          <CardTitle className='text-base'>Postgres extensions</CardTitle>
          {query.isLoading || !status?.postgresExtensions ? (
            <Skeleton className='h-5 w-16' />
          ) : (
            <Badge
              variant={postureBadgeVariant(status.postgresExtensions.status)}
            >
              {status.postgresExtensions.status}
            </Badge>
          )}
        </CardHeader>
        <CardContent className='space-y-3'>
          {query.isLoading || !status?.postgresExtensions ? (
            <Skeleton className='h-12 w-full' />
          ) : (
            <>
              <p className='text-sm'>
                {status.postgresExtensions.operatorMessage}
              </p>
              {status.postgresExtensions.enableHint ? (
                <p className='font-mono text-xs text-muted-foreground'>
                  {status.postgresExtensions.enableHint}
                </p>
              ) : null}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Extension</TableHead>
                    <TableHead>Present</TableHead>
                    <TableHead>Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {status.postgresExtensions.extensions.map((extension) => (
                    <TableRow key={extension.name}>
                      <TableCell className='font-mono text-xs'>
                        {extension.name}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            extension.present ? 'secondary' : 'destructive'
                          }
                        >
                          {extension.present ? 'yes' : 'no'}
                        </Badge>
                      </TableCell>
                      <TableCell className='max-w-md text-sm text-muted-foreground'>
                        {extension.role}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className='text-base'>Capabilities</CardTitle>
        </CardHeader>
        <CardContent className='p-0'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Capability</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Declared</TableHead>
                <TableHead>Message / enable hint</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.isLoading ? (
                <TableRow>
                  <TableCell colSpan={4} className='h-20'>
                    <Skeleton className='mx-auto h-5 w-2/3' />
                  </TableCell>
                </TableRow>
              ) : capabilities.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className='h-20 text-center text-muted-foreground'
                  >
                    No capability declarations reported.
                  </TableCell>
                </TableRow>
              ) : (
                capabilities.map((capability) => (
                  <TableRow key={capability.id}>
                    <TableCell className='font-medium'>
                      {capability.label}
                      <div className='font-mono text-xs text-muted-foreground'>
                        {capability.id} · {capability.envKey}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={postureBadgeVariant(capability.status)}>
                        {capability.status}
                      </Badge>
                    </TableCell>
                    <TableCell className='font-mono text-xs'>
                      {String(capability.declared)}
                    </TableCell>
                    <TableCell className='max-w-md space-y-1 text-sm'>
                      <p>{capability.operatorMessage}</p>
                      {capability.enableHint ? (
                        <p className='font-mono text-xs text-muted-foreground'>
                          {capability.enableHint}
                        </p>
                      ) : null}
                      {capability.note ? (
                        <p className='text-xs text-muted-foreground'>
                          {capability.note}
                        </p>
                      ) : null}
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
                    <TableCell className='text-xs tabular-nums'>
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
              <div className='overflow-hidden rounded-md border'>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Key</TableHead>
                      <TableHead>Value</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(runtime.values ?? {}).length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={2}
                          className='text-sm text-muted-foreground'
                        >
                          No non-prompt values in this snapshot.
                        </TableCell>
                      </TableRow>
                    ) : (
                      Object.entries(runtime.values ?? {}).map(
                        ([key, value]) => (
                          <TableRow key={key}>
                            <TableCell className='font-mono text-xs'>
                              {key}
                            </TableCell>
                            <TableCell className='max-w-md font-mono text-xs break-all'>
                              {value === null || value === undefined
                                ? '—'
                                : typeof value === 'object'
                                  ? JSON.stringify(value)
                                  : String(value)}
                            </TableCell>
                          </TableRow>
                        )
                      )
                    )}
                  </TableBody>
                </Table>
              </div>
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
                            <span className='font-medium'>
                              {row.sourceName}
                            </span>
                            <span className='font-mono text-xs text-muted-foreground'>
                              {row.sourceKey}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>{row.status}</TableCell>
                        <TableCell className='text-xs tabular-nums'>
                          {row.importedRowCount ?? '—'}
                          {row.rejectedRowCount
                            ? ` / ${row.rejectedRowCount} rejected`
                            : ''}
                        </TableCell>
                        <TableCell className='text-xs whitespace-nowrap'>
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
            <div className='grid gap-1.5'>
              <label
                className='text-xs text-muted-foreground'
                htmlFor='leaflet-limit'
              >
                Leaflet ingest limit (optional)
              </label>
              <Input
                id='leaflet-limit'
                type='number'
                min={1}
                max={50000}
                value={leafletLimit}
                placeholder='All eligible chunks'
                onChange={(event) => setLeafletLimit(event.target.value)}
                className='w-48'
              />
            </div>
            <Button
              variant='outline'
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'retention-dry',
                  () => api.post('/admin/ops/retention/run', { dryRun: true }),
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
                  () => api.post('/admin/ops/retention/run', { dryRun: false }),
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
            <Button
              variant='outline'
              disabled={busy !== null}
              onClick={() =>
                void runOps(
                  'reindex-leaflet-dry',
                  () =>
                    api.post('/admin/ops/lightrag/reindex', {
                      workspace: 'leaflet',
                      dryRun: true,
                    }),
                  'Leaflet reindex dry-run finished'
                )
              }
            >
              Leaflet reindex dry-run
            </Button>
            <Button
              variant='destructive'
              disabled={busy !== null}
              onClick={() => {
                const parsed =
                  leafletLimit.trim() === '' ? undefined : Number(leafletLimit)
                if (
                  parsed !== undefined &&
                  (!Number.isInteger(parsed) || parsed < 1 || parsed > 50000)
                ) {
                  toast.error('Limit must be an integer between 1 and 50000')
                  return
                }
                void runOps(
                  'reindex-leaflet',
                  () =>
                    api.post('/admin/ops/lightrag/reindex', {
                      workspace: 'leaflet',
                      reset: true,
                      ...(parsed === undefined ? {} : { limit: parsed }),
                    }),
                  'Leaflet reindex enqueued'
                )
              }}
            >
              Leaflet reindex (reset)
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
