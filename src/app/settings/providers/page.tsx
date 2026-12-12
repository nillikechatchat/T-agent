'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Server,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Eye,
  EyeOff,
  Power,
  ExternalLink,
  Zap,
  CheckCircle2,
  AlertCircle,
  Download,
} from 'lucide-react'

interface CustomProvider {
  id: string
  name: string
  baseUrl: string
  apiKey?: string
  apiKeyMasked?: string
  apiKeyConfigured?: boolean
  models: Array<{ id: string; name: string }>
  enabled: boolean
}

export default function ProvidersSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [providers, setProviders] = useState<CustomProvider[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<CustomProvider | null>(null)
  const [form, setForm] = useState({ name: '', baseUrl: '', apiKey: '', enabled: true })
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [syncingId, setSyncingId] = useState<string | null>(null)

  useEffect(() => {
    api<{ providers: CustomProvider[] } | CustomProvider[]>('/api/providers/custom')
      .then((data) => {
        setProviders(Array.isArray(data) ? data : data.providers || [])
        setLoading(false)
      })
      .catch((e) => {
        toast.error('加载自定义服务商失败', { description: e.message })
        setLoading(false)
      })
  }, [])

  const handleSyncModels = async (p: CustomProvider) => {
    setSyncingId(p.id)
    try {
      const res = await api<{
        ok: boolean
        latencyMs: number
        discoveredCount: number
        addedCount: number
        models: Array<{ id: string; name: string }>
        error?: string
      }>(`/api/providers/custom/${p.id}/sync-models`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        toast.error('模型拉取失败', { description: res.error })
        return
      }
      setProviders((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, models: res.models } : item))
      )
      toast.success(`已拉取 ${res.discoveredCount} 个模型，新增 ${res.addedCount} 个 (${res.latencyMs}ms)`)
    } catch (e) {
      toast.error('拉取模型失败', { description: (e as Error).message })
    } finally {
      setSyncingId(null)
    }
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', baseUrl: '', apiKey: '', enabled: true })
    setShowKey(false)
    setDialogOpen(true)
  }

  const openEdit = (p: CustomProvider) => {
    setEditing(p)
    setForm({ name: p.name, baseUrl: p.baseUrl, apiKey: p.apiKey || '', enabled: p.enabled })
    setShowKey(false)
    setDialogOpen(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      if (editing) {
        await api(`/api/providers/custom/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        })
        setProviders((prev) => prev.map((p) => (p.id === editing.id ? { ...p, ...form } : p)))
        toast.success('服务商已更新')
      } else {
        const res = await api<CustomProvider>('/api/providers/custom', {
          method: 'POST',
          body: JSON.stringify(form),
        })
        setProviders((prev) => [...prev, { ...res, apiKey: form.apiKey }])
        toast.success('服务商已创建')
      }
      setDialogOpen(false)
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api(`/api/providers/custom/${id}`, { method: 'DELETE' })
      setProviders((prev) => prev.filter((p) => p.id !== id))
      toast.success('服务商已删除')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-5 w-5" /> 自定义服务商
            </CardTitle>
            <CardDescription>配置 OpenAI 兼容 API 的服务商，为智能体提供更多模型选择</CardDescription>
          </div>
          <Button onClick={openCreate} size="sm" className="gap-1">
            <Plus className="h-4 w-4" /> 添加服务商
          </Button>
        </CardHeader>
        <CardContent>
          {providers.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">暂无自定义服务商，点击上方按钮添加</p>
          ) : (
            <div className="space-y-3">
              {providers.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.name}</span>
                      <Badge variant={p.enabled ? 'default' : 'outline'} className="h-4 text-[10px] px-1.5">
                        {p.enabled ? '启用' : '禁用'}
                      </Badge>
                      {p.enabled ? (
                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <AlertCircle className="h-3 w-3 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <ExternalLink className="h-3 w-3" /> {p.baseUrl}
                    </div>
                    {p.models.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {p.models.map((m) => (
                          <Badge key={m.id} variant="secondary" className="h-4 text-[10px] px-1.5">
                            {m.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1"
                      disabled={syncingId === p.id}
                      onClick={() => handleSyncModels(p)}
                    >
                      {syncingId === p.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      拉取模型
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(p.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑服务商' : '添加自定义服务商'}</DialogTitle>
            <DialogDescription>
              配置 OpenAI 兼容 API 的服务商。API Key 将加密存储。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="provider-name">服务商名称</Label>
              <Input id="provider-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="如 My-DeepSeek" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="provider-url">Base URL</Label>
              <Input id="provider-url" value={form.baseUrl} onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))} placeholder="https://api.deepseek.com/v1" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="provider-key">API Key</Label>
              <div className="flex gap-1.5">
                <Input
                  id="provider-key"
                  type={showKey ? 'text' : 'password'}
                  value={form.apiKey}
                  onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
                  placeholder={editing ? '留空不修改' : 'sk-...'}
                />
                <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setShowKey(!showKey)}>
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
            <Button onClick={handleSave} disabled={saving || !form.name || !form.baseUrl || (!editing && !form.apiKey)}>
              {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              {editing ? '保存' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
