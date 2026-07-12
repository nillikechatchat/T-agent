'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { DollarSign, Save, Loader2, RotateCcw } from 'lucide-react'

interface ModelPricing {
  id: string
  modelId: string
  modelName: string
  inputPrice: number | null
  outputPrice: number | null
}

export default function ModelSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pricings, setPricings] = useState<ModelPricing[]>([])
  const [editValues, setEditValues] = useState<Record<string, { input: string; output: string }>>({})

  useEffect(() => {
    api<ModelPricing[]>('/api/settings/model-pricing')
      .then((data) => {
        setPricings(data)
        const edits: Record<string, { input: string; output: string }> = {}
        for (const p of data) {
          edits[p.id] = {
            input: p.inputPrice != null ? String(p.inputPrice) : '',
            output: p.outputPrice != null ? String(p.outputPrice) : '',
          }
        }
        setEditValues(edits)
        setLoading(false)
      })
      .catch((e) => {
        toast.error('加载模型价格失败', { description: e.message })
        setLoading(false)
      })
  }, [])

  const setInput = useCallback((id: string, v: string) => {
    setEditValues((prev) => ({ ...prev, [id]: { ...prev[id], input: v } }))
  }, [])

  const setOutput = useCallback((id: string, v: string) => {
    setEditValues((prev) => ({ ...prev, [id]: { ...prev[id], output: v } }))
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      const body: Array<{ id: string; inputPrice?: number; outputPrice?: number }> = []
      for (const p of pricings) {
        const edits = editValues[p.id]
        if (!edits) continue
        const origInput = p.inputPrice != null ? String(p.inputPrice) : ''
        const origOutput = p.outputPrice != null ? String(p.outputPrice) : ''
        if (edits.input === origInput && edits.output === origOutput) continue
        body.push({
          id: p.id,
          ...(edits.input !== origInput ? { inputPrice: edits.input ? parseFloat(edits.input) : undefined } : {}),
          ...(edits.output !== origOutput ? { outputPrice: edits.output ? parseFloat(edits.output) : undefined } : {}),
        })
      }
      if (body.length === 0) {
        toast.info('没有需要保存的更改')
        setSaving(false)
        return
      }
      for (const item of body) {
        await api(`/api/settings/model-pricing/${item.id}`, {
          method: 'PUT',
          body: JSON.stringify(item),
        })
      }
      toast.success('模型价格已更新')
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5" /> 模型价格配置
          </CardTitle>
          <CardDescription>为每个模型设置输入/输出 token 价格（单位：元/1K token），用于成本核算</CardDescription>
        </CardHeader>
        <CardContent>
          {pricings.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">暂无模型价格数据</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-64">模型</TableHead>
                  <TableHead>输入价格 (元/1K)</TableHead>
                  <TableHead>输出价格 (元/1K)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pricings.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs">{p.modelName || p.modelId}</TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={editValues[p.id]?.input ?? ''}
                        onChange={(e) => setInput(p.id, e.target.value)}
                        className="w-28 h-8 text-xs"
                        placeholder="0"
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={editValues[p.id]?.output ?? ''}
                        onChange={(e) => setOutput(p.id, e.target.value)}
                        className="w-28 h-8 text-xs"
                        placeholder="0"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2 justify-end">
        <Button variant="outline" onClick={() => {
          const resets: Record<string, { input: string; output: string }> = {}
          for (const p of pricings) {
            resets[p.id] = {
              input: p.inputPrice != null ? String(p.inputPrice) : '',
              output: p.outputPrice != null ? String(p.outputPrice) : '',
            }
          }
          setEditValues(resets)
        }}>
          <RotateCcw className="h-4 w-4 mr-1" /> 重置
        </Button>
        <Button onClick={handleSave} disabled={saving} className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
          保存
        </Button>
      </div>
    </div>
  )
}
