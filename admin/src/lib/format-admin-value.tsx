import type { ReactNode } from 'react'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const ID_LIKE_KEY = /^(id|.*[Ii]d)$/

/** Columns operators usually care about before opaque identifiers. */
const PREFERRED_COLUMNS = [
  'email',
  'nickname',
  'name',
  'title',
  'docType',
  'qaId',
  'question',
  'answer',
  'key',
  'action',
  'status',
  'role',
  'safetyLabel',
  'category',
  'deviceName',
  'deviceType',
  'platform',
  'contentZh',
  'contentEn',
  'value',
  'locale',
  'timezone',
  'createdAt',
  'updatedAt',
  'lastLoginAt',
  'lastUsedAt',
  'expiresAt',
  'revokedAt',
  'isActive',
  'isEmailVerified',
] as const

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isIdLikeKey(key: string): boolean {
  return ID_LIKE_KEY.test(key)
}

export function shortenId(value: string): string {
  if (value.length <= 12) return value
  return `${value.slice(0, 8)}…${value.slice(-4)}`
}

function formatPrimitive(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text)
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  return text
}

/** Plain-string formatting for places that cannot render nodes. */
export function formatAdminText(value: unknown): string {
  if (isUuid(value)) return shortenId(value)
  return formatPrimitive(value)
}

/** Table/detail cell: UUIDs stay short with the full value on hover. */
export function formatAdminCell(value: unknown): ReactNode {
  if (isUuid(value)) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className='cursor-help font-mono text-xs'>
            {shortenId(value)}
          </span>
        </TooltipTrigger>
        <TooltipContent className='max-w-sm font-mono text-xs break-all'>
          {value}
        </TooltipContent>
      </Tooltip>
    )
  }
  return formatPrimitive(value)
}

/**
 * Prefer human-readable columns; keep one locator id at the end when present.
 * Opaque `*Id` fields otherwise crowd out useful content in narrow tables.
 */
export function pickDisplayColumns(
  keys: Iterable<string>,
  options?: { idField?: string; max?: number }
): string[] {
  const max = options?.max ?? 8
  const idField = options?.idField
  const available = new Set(keys)
  const picked: string[] = []

  for (const key of PREFERRED_COLUMNS) {
    if (available.has(key)) picked.push(key)
  }

  const rest = [...available].filter((key) => !picked.includes(key))
  const meaningful = rest.filter((key) => !isIdLikeKey(key))
  const ids = rest.filter((key) => isIdLikeKey(key))

  for (const key of meaningful) {
    if (picked.length >= max) break
    picked.push(key)
  }

  if (picked.length < max) {
    const locator =
      (idField && available.has(idField) ? idField : undefined) ??
      (available.has('id') ? 'id' : ids[0])
    if (locator && !picked.includes(locator)) picked.push(locator)
  }

  for (const key of ids) {
    if (picked.length >= max) break
    if (!picked.includes(key)) picked.push(key)
  }

  return picked.slice(0, max)
}

export function humanizeFieldKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase())
}
