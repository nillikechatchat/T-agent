'use client'

import { PluginMarketSection } from '@/components/settings/plugin-market-section'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Plug } from 'lucide-react'

export default function PluginsPage() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plug className="h-5 w-5" /> 插件管理
          </CardTitle>
          <CardDescription>浏览、安装和管理平台插件，扩展智能体功能</CardDescription>
        </CardHeader>
        <CardContent>
          <PluginMarketSection />
        </CardContent>
      </Card>
    </div>
  )
}
