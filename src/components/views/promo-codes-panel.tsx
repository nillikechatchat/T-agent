'use client'

import { useCallback, useEffect, useState } from 'react'
import { Ban, Copy, Plus, RefreshCw, Tag, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

interface PromoCode {
  code: string
  type: 'percent' | 'fixed'
  value: number
  planId?: string
  maxUses: number
  usedCount: number
  expiresAt: string | null
  note: string
  createdAt: string
  disabled?: boolean
}

interface PromoSummary {
  total: number
  active: number
  used: number
  disabled: number
}

interface PlanOption {
  id: string
  name: string
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '不限'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

function discountLabel(promo: PromoCode): string {
  return promo.type === 'percent' ? `${promo.value}% OFF` : `¥${promo.value} OFF`
}

export function PromoCodesPanel() {
  const [promos, setPromos] = useState<PromoCode[]>([])
  const [summary, setSummary] = useState<PromoSummary>({ total: 0, active: 0, used: 0, disabled: 0 })
  const [plans, setPlans] = useState<PlanOption[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyCode, setBusyCode] = useState('')
  const [form, setForm] = useState({
    code: '',
    type: 'percent',
    value: '20',
    planId: 'all',
    maxUses: '50',
    expiresInDays: '30',
    note: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ promos: PromoCode[]; summary?: PromoSummary }>('/api/admin/promos')
      setPromos(data.promos || [])
      setSummary(data.summary || { total: data.promos?.length || 0, active: 0, used: 0, disabled: 0 })
    } catch (e) {
      toast.error('加载优惠码失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  const loadPlans = useCallback(async () => {
    try {
      const data = await api<{ plans: PlanOption[] }>('/api/billing')
      setPlans(data.plans || [])
    } catch {
      setPlans([])
    }
  }, [])

  useEffect(() => {
    void load()
    void loadPlans()
  }, [load, loadPlans])

  const create = async () => {
    setCreating(true)
    try {
      const value = Number(form.value)
      const maxUses = Math.max(1, Math.min(10000, Math.trunc(Number(form.maxUses) || 1)))
      const expiresInDays = form.expiresInDays.trim()
      const data = await api<{ promo: PromoCode }>('/api/admin/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code.trim() || undefined,
          type: form.type,
          value,
          ...(form.planId !== 'all' ? { planId: form.planId } : {}),
          maxUses,
          ...(expiresInDays ? { expiresInDays: Math.max(1, Number(expiresInDays) || 1) } : {}),
          note: form.note.trim(),
        }),
      })
      toast.success(`已创建优惠码 ${data.promo.code}`)
      setForm((current) => ({ ...current, code: '', note: '' }))
      await load()
    } catch (e) {
      toast.error('创建优惠码失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  const setDisabled = async (promo: PromoCode, disabled: boolean) => {
    setBusyCode(promo.code)
    try {
      await api('/api/admin/promos', {
        method: 'PATCH',
        body: JSON.stringify({ code: promo.code, disabled }),
      })
      toast.success(disabled ? '优惠码已停用' : '优惠码已恢复')
      await load()
    } catch (e) {
      toast.error('更新优惠码失败', { description: (e as Error).message })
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

  const isActive = (promo: PromoCode): boolean =>
    !promo.disabled &&
    promo.usedCount < promo.maxUses &&
    (!promo.expiresAt || new Date(promo.expiresAt).getTime() > Date.now())

  return (
    <Card className="border-border/60">
      <CardHeader className="gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <Tag className="h-3.5 w-3.5" />
              </span>
              优惠码管理
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              百分比折扣可直接在 Stripe 结算生效；总 {summary.total} · 有效 {summary.active} · 已使用 {summary.used} · 停用 {summary.disabled}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            刷新
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
          <div className="space-y-1">
            <Label className="text-[10px]">自定义码</Label>
            <Input
              value={form.code}
              onChange={(event) => setForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))}
              placeholder="留空随机生成"
              className="h-9 text-xs uppercase"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">类型</Label>
            <Select value={form.type} onValueChange={(value) => setForm((current) => ({ ...current, type: value }))}>
              <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="percent">百分比折扣</SelectItem>
                <SelectItem value="fixed">固定金额</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">{form.type === 'percent' ? '折扣 (%)' : '金额 (¥)'}</Label>
            <Input
              type="number"
              min={1}
              value={form.value}
              onChange={(event) => setForm((current) => ({ ...current, value: event.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">适用套餐</Label>
            <Select value={form.planId} onValueChange={(value) => setForm((current) => ({ ...current, planId: value }))}>
              <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部套餐</SelectItem>
                {plans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">可用次数</Label>
            <Input
              type="number"
              min={1}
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
              placeholder="例如：首发活动"
              className="h-9 text-xs"
            />
          </div>
        </div>
        <Button size="sm" className="self-start" onClick={() => void create()} disabled={creating}>
          {creating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          创建优惠码
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {loading && promos.length === 0 && (
          <div className="space-y-2 p-4">
            {[0, 1].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-muted/40" />)}
          </div>
        )}
        {!loading && promos.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Tag className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium">暂无优惠码</p>
            <p className="text-xs text-muted-foreground">创建限时折扣，推动首批付费转化。</p>
          </div>
        )}
        {promos.length > 0 && (
          <div className="divide-y divide-border/60">
            {promos.map((promo) => {
              const active = isActive(promo)
              return (
                <div key={promo.code} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold tracking-widest">
                        {promo.code}
                      </code>
                      <Badge variant="outline" className="text-[10px]">{discountLabel(promo)}</Badge>
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[10px]',
                          active
                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-zinc-500/20 bg-zinc-500/10 text-muted-foreground'
                        )}
                      >
                        {promo.disabled ? '已停用' : active ? '有效' : promo.usedCount >= promo.maxUses ? '已用完' : '已过期'}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {promo.planId ? `套餐 ${promo.planId}` : '全部套餐'} · 已用 {promo.usedCount}/{promo.maxUses} · 到期 {formatDate(promo.expiresAt)}
                      {promo.note ? ` · ${promo.note}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => void copyCode(promo.code)}>
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={busyCode === promo.code}
                      onClick={() => void setDisabled(promo, !promo.disabled)}
                    >
                      {busyCode === promo.code
                        ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        : promo.disabled ? <Undo2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                      {promo.disabled ? '恢复' : '停用'}
                    </Button>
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
