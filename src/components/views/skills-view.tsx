'use client'

// Skill 市场视图：技能管理 + MCP 配置
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Sparkles, Plus, Trash2, Plug, Search, Globe, Brain, Code2, FileText, Database, Zap, Settings } from 'lucide-react'

// 预置技能列表
const PRESET_SKILLS = [
  { id: 'aihot', name: 'AI HOT 资讯', desc: '实时获取 AI 行业资讯和日报', icon: Globe, category: '资讯', installed: true, source: 'aihot.virxact.com/aihot-skill' },
  { id: 'web-search', name: '联网检索', desc: '对话中联网搜索最新信息', icon: Search, category: '工具', installed: true, source: '内置' },
  { id: 'memory', name: '记忆模块', desc: '智能体记忆提取与检索', icon: Brain, category: '记忆', installed: true, source: '内置' },
  { id: 'dream', name: '做梦模块', desc: '离线记忆整理与洞察生成', icon: Sparkles, category: '记忆', installed: true, source: '内置' },
  { id: 'code-exec', name: '代码执行', desc: '安全沙箱中执行代码', icon: Code2, category: '工具', installed: false, source: '即将上线' },
  { id: 'file-analysis', name: '文件分析', desc: '上传文件自动提取内容', icon: FileText, category: '工具', installed: true, source: '内置' },
  { id: 'rag', name: 'RAG 检索', desc: '向量检索增强生成', icon: Database, category: '检索', installed: false, source: '即将上线' },
  { id: 'workflow', name: '工作流引擎', desc: '多智能体链式编排', icon: Zap, category: '编排', installed: true, source: '内置' },
]

const CATEGORY_COLORS: Record<string, string> = {
  '资讯': 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
  '工具': 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  '记忆': 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  '检索': 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  '编排': 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
}

export function SkillsView() {
  const [tab, setTab] = useState<'skills' | 'mcp'>('skills')
  const [mcpServers, setMcpServers] = useState<Array<{ id: string; name: string; url: string; command: string; enabled: boolean }>>([
    { id: '1', name: 'filesystem', url: 'npx @anthropic-ai/mcp-filesystem', command: 'npx', enabled: false },
  ])
  const [newMcp, setNewMcp] = useState({ name: '', url: '', command: '' })

  const addMcp = () => {
    if (!newMcp.name.trim() || !newMcp.url.trim()) return
    setMcpServers([...mcpServers, { id: Date.now().toString(), ...newMcp, enabled: true }])
    setNewMcp({ name: '', url: '', command: '' })
  }

  const toggleMcp = (id: string) => {
    setMcpServers(mcpServers.map(s => s.id === id ? { ...s, enabled: !s.enabled } : s))
  }

  const deleteMcp = (id: string) => {
    setMcpServers(mcpServers.filter(s => s.id !== id))
  }

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Skill 市场</h2>
          <Badge variant="outline" className="font-mono text-[10px]">v3.3.0</Badge>
        </div>
        <p className="text-sm text-muted-foreground">管理技能与 MCP 服务器，扩展智能体能力</p>
      </div>

      {/* Tab */}
      <div className="flex items-center gap-2">
        <button onClick={() => setTab('skills')} className={cn('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', tab === 'skills' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <Sparkles className="h-3.5 w-3.5" /> 技能市场
        </button>
        <button onClick={() => setTab('mcp')} className={cn('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', tab === 'mcp' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <Plug className="h-3.5 w-3.5" /> MCP 配置
          <Badge variant="outline" className="ml-1 h-4 text-[9px] px-1.5">{mcpServers.length}</Badge>
        </button>
      </div>

      {/* 技能市场 */}
      {tab === 'skills' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {PRESET_SKILLS.map((skill, idx) => {
            const Icon = skill.icon
            return (
              <Card key={skill.id} className="group relative overflow-hidden hover:shadow-lg hover:border-violet-500/40 transition-all stagger-in" style={{ animationDelay: `${Math.min(idx * 40, 300)}ms` }}>
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    {skill.installed ? (
                      <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-0 text-[9px]">已安装</Badge>
                    ) : (
                      <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-0 text-[9px]">即将上线</Badge>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">{skill.name}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{skill.desc}</p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className={cn('text-[9px] px-1.5 py-0.5 rounded font-medium', CATEGORY_COLORS[skill.category] || 'bg-muted text-muted-foreground')}>{skill.category}</span>
                    <span className="text-[10px] text-muted-foreground font-mono">{skill.source}</span>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* MCP 配置 */}
      {tab === 'mcp' && (
        <div className="space-y-4">
          {/* 说明 */}
          <Card className="border-violet-500/20 bg-violet-500/5">
            <CardContent className="p-4">
              <div className="flex items-start gap-2">
                <Plug className="h-4 w-4 text-violet-500 mt-0.5 shrink-0" />
                <div className="text-xs text-muted-foreground space-y-1">
                  <p><span className="font-medium text-foreground">MCP (Model Context Protocol)</span> 是标准化的 AI 工具调用协议。</p>
                  <p>配置 MCP 服务器后，对话中的智能体可自动调用这些工具（文件系统、数据库、API 等）。</p>
                  <p>支持 <code className="bg-muted px-1 rounded">npx</code> 命令行启动 或 <code className="bg-muted px-1 rounded">URL</code> 远程服务器。</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 已配置的 MCP 服务器 */}
          <div className="space-y-2">
            {mcpServers.map(server => (
              <Card key={server.id} className="overflow-hidden">
                <CardContent className="p-3 flex items-center gap-3">
                  <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg shrink-0', server.enabled ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground')}>
                    <Plug className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{server.name}</span>
                      <Badge variant="outline" className="h-4 text-[9px] px-1.5">{server.enabled ? '已启用' : '已禁用'}</Badge>
                    </div>
                    <div className="text-[10px] text-muted-foreground font-mono truncate">{server.url}</div>
                  </div>
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => toggleMcp(server.id)}>
                    {server.enabled ? '禁用' : '启用'}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10" onClick={() => deleteMcp(server.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* 添加新 MCP 服务器 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 text-emerald-500" /> 添加 MCP 服务器
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">名称</Label>
                  <Input value={newMcp.name} onChange={(e) => setNewMcp({ ...newMcp, name: e.target.value })} placeholder="如：filesystem" className="h-8 text-sm" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">启动命令</Label>
                  <Input value={newMcp.command} onChange={(e) => setNewMcp({ ...newMcp, command: e.target.value })} placeholder="如：npx" className="h-8 text-sm" />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">URL 或命令参数</Label>
                <Input value={newMcp.url} onChange={(e) => setNewMcp({ ...newMcp, url: e.target.value })} placeholder="如：npx @anthropic-ai/mcp-filesystem /path" className="h-8 text-sm" />
              </div>
              <Button onClick={addMcp} disabled={!newMcp.name.trim() || !newMcp.url.trim()} size="sm" className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                <Plus className="h-3.5 w-3.5 mr-1" /> 添加服务器
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
