import { Lamp, type LucideProps } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Lucent Admin mark: Lucide Lamp (light / illumination). */
export function Logo({ className, ...props }: LucideProps) {
  return (
    <Lamp
      aria-label='Lucent Admin'
      className={cn('size-8', className)}
      {...props}
    />
  )
}
