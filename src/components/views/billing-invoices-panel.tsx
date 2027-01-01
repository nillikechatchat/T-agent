'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileText, RefreshCw, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

interface InvoiceRecord {
  id: string
  userId: string
  paymentId: string
  tradeNo: string
  provider: string
  planId: string
  amount: number
  titleType: 'personal' | 'company'
  title: string
  taxNo?: string
  email: string
  status: 'pending' | 'issued' | 'rejected'
  note?: string
  createdAt: string
  issuedAt?: string
}

const STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  issued: '已开票',
  rejected: '已驳回',
}

const STATUS_STYLE: Record<string, string> = {
  pending: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  issued: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  rejected: 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300',
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function BillingInvoicesPanel() {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([])
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const query = status === 'all' ? '' : `?status=${status}`
      const data = await api<{ invoices: InvoiceRecord[] }>(`/api/admin/invoices${query}`)
      setInvoices(data.invoices || [])
    } catch (e) {
      toast.error('加载发票申请失败', { description: (e as Error).message })
      setInvoices([])
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => {
    void load()
  }, [load])

  const updateStatus = async (invoice: InvoiceRecord, nextStatus: 'pending' | 'issued' | 'rejected') => {
    setBusyId(invoice.id)
    try {
      await api('/api/admin/invoices', {
        method: 'PATCH',
        body: JSON.stringify({
          id: invoice.id,
          status: nextStatus,
          note: nextStatus === 'issued'
            ? '已开具，请查收接收邮箱'
            : nextStatus === 'rejected'
              ? '管理员驳回，请核对抬头/税号后重新申请'
              : undefined,
        }),
      })
      toast.success(nextStatus === 'issued' ? '已标记开票' : nextStatus === 'rejected' ? '已驳回申请' : '已恢复待处理')
      await load()
    } catch (e) {
      toast.error('更新开票状态失败', { description: (e as Error).message })
    } finally {
      setBusyId('')
    }
  }

  return (
    <Card className="border-border/60">
      <CardHeader className="gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                <FileText className="h-3.5 w-3.5" />
              </span>
              发票申请
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              用户基于已支付订单提交，管理员在此完成开票或驳回
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="pending">待处理</SelectItem>
                <SelectItem value="issued">已开票</SelectItem>
                <SelectItem value="rejected">已驳回</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              刷新
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading && invoices.length === 0 && (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((item) => <Skeleton key={item} className="h-16 rounded-xl" />)}
          </div>
        )}
        {!loading && invoices.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <FileText className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium">暂无发票申请</p>
            <p className="text-xs text-muted-foreground">用户完成支付后，可在套餐账单页提交开票申请。</p>
          </div>
        )}
        {invoices.length > 0 && (
          <div className="divide-y divide-border/60">
            {invoices.map((invoice) => (
              <div key={invoice.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold">{invoice.title}</span>
                    <Badge variant="outline" className={cn('text-[10px]', STATUS_STYLE[invoice.status])}>
                      {STATUS_LABEL[invoice.status]}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">
                      {invoice.titleType === 'company' ? '企业' : '个人'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                    <span className="font-mono">用户 {invoice.userId}</span>
                    <span className="font-mono">订单 {invoice.tradeNo}</span>
                    <span>{invoice.email}</span>
                    {invoice.taxNo && <span className="font-mono">税号 {invoice.taxNo}</span>}
                  </div>
                  {invoice.note && <p className="text-[10px] text-muted-foreground">备注：{invoice.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right">
                    <div className="text-sm font-semibold tabular-nums">¥{invoice.amount.toFixed(2)}</div>
                    <div className="text-[10px] text-muted-foreground">{formatDate(invoice.createdAt)}</div>
                  </div>
                  {invoice.status !== 'issued' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-[11px]"
                      disabled={busyId === invoice.id}
                      onClick={() => void updateStatus(invoice, 'issued')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      已开票
                    </Button>
                  )}
                  {invoice.status !== 'rejected' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-[11px] text-rose-600 hover:text-rose-500"
                      disabled={busyId === invoice.id}
                      onClick={() => void updateStatus(invoice, 'rejected')}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      驳回
                    </Button>
                  )}
                  {invoice.status !== 'pending' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-[11px]"
                      disabled={busyId === invoice.id}
                      onClick={() => void updateStatus(invoice, 'pending')}
                    >
                      恢复待处理
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
