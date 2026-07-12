'use client'

import { useState, useEffect } from 'react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Sun, Moon, Monitor, Palette } from 'lucide-react'

type SettingEntry = { value: string; secret: boolean }
type SettingsResponse = { settings: Record<string, SettingEntry> }

const PRESETS = [
  { key: 'default', label: '默认', gradient: 'from-emerald-500 to-teal-500' },
  { key: 'ocean', label: '海洋', gradient: 'from-blue-500 to-cyan-500' },
  { key: 'sunset', label: '日落', gradient: 'from-orange-500 to-pink-500' },
  { key: 'forest', label: '森林', gradient: 'from-green-500 to-lime-500' },
  { key: 'violet', label: '紫罗兰', gradient: 'from-violet-500 to-purple-500' },
]

export default function AppearancePage() {
  const { theme, setTheme } = useTheme()
  const [loading, setLoading] = useState(true)
  const [preset, setPreset] = useState('default')

  useEffect(() => {
    api<SettingsResponse>('/api/settings')
      .then((s) => {
        const vals: Record<string, string> = {}
        for (const [k, v] of Object.entries(s.settings || {})) {
          if (!v.secret) vals[k] = v.value
        }
        setPreset(vals['general.themePreset'] || 'default')
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  const handleTheme = async (t: 'light' | 'dark' | 'system') => {
    setTheme(t)
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ 'general.theme': t }),
      })
    } catch (e) {
      toast.error('主题保存失败', { description: (e as Error).message })
    }
  }

  const handlePreset = async (key: string) => {
    setPreset(key)
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ 'general.themePreset': key }),
      })
      toast.success('主题预设已更新')
    } catch (e) {
      toast.error('预设保存失败', { description: (e as Error).message })
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sun className="h-5 w-5" /> 色彩模式
          </CardTitle>
          <CardDescription>选择平台的全局色彩主题</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3">
            {([
              { key: 'light', label: '浅色模式', icon: Sun, desc: '明亮清爽的浅色主题' },
              { key: 'dark', label: '深色模式', icon: Moon, desc: '护眼的深色主题' },
              { key: 'system', label: '跟随系统', icon: Monitor, desc: '自动跟随系统主题设置' },
            ] as const).map(({ key, label, icon: Icon, desc }) => (
              <button
                key={key}
                onClick={() => handleTheme(key)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-xl border-2 p-4 w-40 transition-colors',
                  theme === key
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-border hover:bg-muted/60'
                )}
              >
                <Icon className={cn('h-6 w-6', theme === key ? 'text-emerald-500' : 'text-muted-foreground')} />
                <span className="text-sm font-medium">{label}</span>
                <span className="text-[10px] text-muted-foreground text-center">{desc}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Palette className="h-5 w-5" /> 主题色预设
          </CardTitle>
          <CardDescription>选择平台的主题色调方案</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3 flex-wrap">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                onClick={() => handlePreset(p.key)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-xl border-2 p-3 w-24 transition-colors',
                  preset === p.key
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-border hover:bg-muted/60'
                )}
              >
                <div className={cn('h-8 w-8 rounded-full bg-gradient-to-br', p.gradient)} />
                <span className="text-xs font-medium">{p.label}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
