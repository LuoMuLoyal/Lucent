import { useState } from 'react'
import { toast } from 'sonner'
import { api, getApiErrorMessage } from '@/lib/lucent-api'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

interface SendResult {
  userId: string
  notificationId: string | null
  inApp: 'created' | 'failed'
  push: 'skipped' | 'sent' | 'not_configured' | 'failed'
  error: string | null
}

interface SendResponse {
  sentAt: string
  results: SendResult[]
}

export function SendNotificationDialog({
  open,
  onOpenChange,
  userId,
  userLabel,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: string
  userLabel: string
}) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [push, setPush] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SendResult | null>(null)

  const send = async () => {
    setBusy(true)
    setResult(null)
    try {
      const { data } = await api.post<SendResponse>(
        '/admin/notifications/send',
        {
          userIds: [userId],
          title: title.trim(),
          content: content.trim(),
          push,
        }
      )
      const outcome = data.results[0] ?? null
      setResult(outcome)
      if (outcome?.inApp === 'created') {
        toast.success(
          outcome.push === 'sent'
            ? 'Notification created and pushed'
            : 'Notification created'
        )
      } else {
        toast.error(outcome?.error ?? 'Notification was not created')
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    setTitle('')
    setContent('')
    setPush(false)
    setResult(null)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) reset()
      }}
    >
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>Send system notification</DialogTitle>
          <DialogDescription>
            Creates a `system_announcement` in-app notification for {userLabel}.
            Only send content the recipient should see.
          </DialogDescription>
        </DialogHeader>
        <div className='grid gap-3'>
          <div className='grid gap-1.5'>
            <Label htmlFor='notify-title'>Title</Label>
            <Input
              id='notify-title'
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor='notify-content'>Content</Label>
            <Textarea
              id='notify-content'
              value={content}
              maxLength={2000}
              rows={4}
              onChange={(event) => setContent(event.target.value)}
            />
          </div>
          <div className='flex items-center gap-2'>
            <Switch id='notify-push' checked={push} onCheckedChange={setPush} />
            <Label htmlFor='notify-push'>Also send a mobile push (JPush)</Label>
          </div>
          {result && (
            <p
              className={
                result.inApp === 'created'
                  ? 'text-xs text-muted-foreground'
                  : 'text-xs text-destructive'
              }
            >
              In-app: {result.inApp} · push: {result.push}
              {result.error ? ` · ${result.error}` : ''}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            disabled={busy || title.trim() === '' || content.trim() === ''}
            onClick={() => void send()}
          >
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
