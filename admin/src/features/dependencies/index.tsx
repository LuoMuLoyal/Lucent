import { useCustom } from '@refinedev/core'
import { RefreshCw } from 'lucide-react'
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

/**
 * True once every sidecar section is present. Refine hands `result.data` an
 * empty object until the query resolves (see the dashboard), so the declared
 * type is the partial snapshot: without this guard `status[key].enabled` throws
 * on the first render and on any failed request, and the root error boundary
 * turns that into the 500 page instead of the error card below.
 */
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
  const { result, query } = useCustom<Partial<Dependencies>>({
    url: '/admin/dependencies',
    method: 'get',
    queryOptions: { retry: false },
  })
  const status = isDependencyStatus(result.data) ? result.data : undefined
  const healthEntries = status
    ? Object.entries(status.health.details).sort(([a], [b]) =>
        a.localeCompare(b)
      )
    : []

  return (
    <AdminPage
      title='Dependencies'
      description='Sidecar enablement and deep health for this deployment'
      actions={
        <Button variant='outline' onClick={() => void query.refetch()}>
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
