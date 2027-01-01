'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Ban,
  CheckCircle2,
  Copy,
  Link2,
  KeyRound,
  Plus,
  RefreshCw,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { buildInviteRegistrationHref } from '@/lib/registration-policy'
import { getSiteUrl } from '@/lib/site-url'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface InviteCode {
  code: string
  createdBy: string
  maxUses: number
  usedCount: number
  expiresAt: string | null
  note: string
  createdAt: string
  disabled?: boolean
  lastUsedAt?: string
}

interface InviteSummary {
  total: number
  active: number
  used: number
  disabled: number
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

export function InviteCodesPanel() {
  const [invites, setInvites] = useState<InviteCode[]>([])
  const [summary, setSummary] = useState<InviteSummary>({ total: 0, active: 0, used: 0, disabled: 0 })
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyCode, setBusyCode] = useState('')
  const [form, setForm] = useState({ maxUses: '1', expiresInDays: '7', note: '' })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ invites: InviteCode[]; summary?: InviteSummary }>('/api/admin/invites')
      setInvites(data.invites || [])
      setSummary(data.summary || { total: data.invites?.length || 0, active: 0, used: 0, disabled: 0 })
    } catch (e) {
      toast.error('加载邀请码失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    setCreating(true)
    try {
      const maxUses = Math.max(1, Math.min(1000, Math.trunc(Number(form.maxUses) || 1)))
      const expiresInDays = form.expiresInDays.trim()
        const data = await api<{ invite: InviteCode }>('/api/admin/invites', {
          method: 'POST',
          body: JSON.stringify({
            maxUses,
            ...(expiresInDays ? { expiresInDays: Math.max(1, Number(expiresInDays) || 1) } : {}),
            note: form.note.trim(),
          }),
        })
      toast.success(`已生成邀请码 ${data.invite.code}`)
      setForm({ maxUses: '1', expiresInDays: '7', note: '' })
      await load()
    } catch (e) {
      toast.error('创建邀请码失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  const setDisabled = async (invite: InviteCode, disabled: boolean) => {
    setBusyCode(invite.code)
    try {
      await api('/api/admin/invites', {
        method: 'PATCH',
        body: JSON.stringify({ code: invite.code, disabled }),
      })
      toast.success(disabled ? '邀请码已停用' : '邀请码已恢复')
      await load()
    } catch (e) {
      toast.error('更新邀请码失败', { description: (e as Error).message })
    } finally {
      setBusyCode('')
    }
  }

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      toast.success(`已复制 ${code}`)
    } catch {
      toast.error('复制失败，请手动选择复制')
    }
  }

  const copyInviteLink = async (code: string) => {
    const href = buildInviteRegistrationHref(getSiteUrl(), code)
    if (!href) return
    try {
      await navigator.clipboard.writeText(href)
      toast.success('已复制邀请注册链接', { description: href })
    } catch {
      window.prompt('请手动复制邀请注册链接', href)
    }
  }

  const isActive = (invite: InviteCode): boolean =>
    !invite.disabled &&
    invite.usedCount < invite.maxUses &&
    (!invite.expiresAt || new Date(invite.expiresAt).getTime() > Date.now())

  return (
    <Card className="border-border/60">
      <CardHeader className="gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <KeyRound className="h-3.5 w-3.5" />
              </span>
              邀请码管理
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              用于内测 / 公测自助注册；总 {summary.total} · 有效 {summary.active} · 已使用 {summary.used} · 停用 {summary.disabled}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            刷新
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-[100px_120px_1fr_auto]">
          <div className="space-y-1">
            <Label className="text-[10px]">可用次数</Label>
            <Input
              type="number"
              min={1}
              max={1000}
              value={form.maxUses}
              onChange={(event) => setForm((current) => ({ ...current, maxUses: event.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">有效天数</Label>
            <Input
              type="number"
              min={1}
              placeholder="留空不限"
              value={form.expiresInDays}
              onChange={(event) => setForm((current) => ({ ...current, expiresInDays: event.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">备注</Label>
            <Input
              value={form.note}
              onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              placeholder="例如：首批内测用户"
              className="h-9 text-xs"
            />
          </div>
          <Button size="sm" className="h-9 self-end" onClick={() => void create()} disabled={creating}>
            {creating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            生成邀请码
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading && invites.length === 0 && (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-muted/40" />)}
          </div>
        )}
        {!loading && invites.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <KeyRound className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium">暂无邀请码</p>
            <p className="text-xs text-muted-foreground">生成邀请码后分享给内测用户，即可通过注册页创建账号。</p>
          </div>
        )}
        {invites.length > 0 && (
          <div className="divide-y divide-border/60">
            {invites.map((invite) => {
              const active = isActive(invite)
              return (
                <div key={invite.code} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold tracking-widest">
                        {invite.code}
                      </code>
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[10px]',
                          active
                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-zinc-500/20 bg-zinc-500/10 text-muted-foreground'
                        )}
                      >
                        {invite.disabled ? '已停用' : active ? '有效' : invite.usedCount >= invite.maxUses ? '已用完' : '已过期'}
                      </Badge>
                      {invite.note && <span className="truncate text-[11px] text-muted-foreground">{invite.note}</span>}
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-[10px] text-muted-foreground">
                      <span>已用 {invite.usedCount}/{invite.maxUses}</span>
                      <span>到期 {formatDate(invite.expiresAt)}</span>
                      <span>最近使用 {formatDate(invite.lastUsedAt)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-[11px]"
                      onClick={() => void copyCode(invite.code)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </Button>
            {active && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-[11px] text-emerald-600 hover:text-emerald-500"
                onClick={() => void copyInviteLink(invite.code)}
              >
                <Link2 className="h-3.5 w-3.5" />
                复制链接
              </Button>
            )}
                    {invite.disabled ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-[11px]"
                        disabled={busyCode === invite.code}
                        onClick={() => void setDisabled(invite, false)}
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        恢复
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-[11px] text-rose-600 hover:text-rose-500"
                        disabled={busyCode === invite.code}
                        onClick={() => void setDisabled(invite, true)}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        停用
                      </Button>
                    )}
                    {active && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
