'use client'

// ====================================================
// 引导式首次使用向导
// 4 步流程：欢迎 → 选择模板 → 配置模型 → 完成
// ====================================================

import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Sparkles,
  Bot,
  MessageSquare,
  Workflow,
  LayoutTemplate,
  ArrowRight,
  ArrowLeft,
  Check,
  Zap,
  BookOpen,
  X,
} from 'lucide-react'

// ====================================================
// 步骤指示器
// ====================================================

function StepIndicator({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center justify-center gap-2 mb-6">
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className="flex items-center gap-2">
          {i > 0 && <div className={cn('w-8 h-px', i <= current ? 'bg-emerald-500' : 'bg-border')} />}
          <div className={cn(
            'w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium transition-all',
            i < current ? 'bg-emerald-500 text-white' :
            i === current ? 'bg-emerald-500/20 text-emerald-600 ring-2 ring-emerald-500' :
            'bg-muted text-muted-foreground'
          )}>
            {i < current ? <Check className="h-3.5 w-3.5" /> : i + 1}
          </div>
        </div>
      ))}
    </div>
  )
}

// ====================================================
// 步骤 1：欢迎
// ====================================================

const FEATURES = [
  { icon: Bot, title: '智能体管理', desc: '创建和管理多种类型的 AI 智能体', color: 'text-emerald-500' },
  { icon: MessageSquare, title: '流式对话', desc: '实时对话，支持 Markdown 和代码高亮', color: 'text-blue-500' },
  { icon: Workflow, title: '工作流编排', desc: '多智能体协作，可视化画布编排', color: 'text-violet-500' },
  { icon: LayoutTemplate, title: '技能管理', desc: '丰富的技能模板，一键安装复用', color: 'text-amber-500' },
]

function WelcomeStep() {
  return (
    <div className="text-center">
      <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white mb-4 shadow-lg shadow-emerald-500/20">
        <Sparkles className="h-8 w-8" />
      </div>
      <h2 className="text-xl font-bold mb-2">欢迎使用 T-agent</h2>
      <p className="text-sm text-muted-foreground mb-6 max-w-md mx-auto">
        T-agent 是一个强大的 AI 智能体管理平台，让您可以创建、编排和管理多个智能体，实现复杂的自动化任务。
      </p>
      <div className="grid grid-cols-2 gap-3 max-w-lg mx-auto">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-lg border border-border bg-card p-3 text-left">
            <f.icon className={cn('h-5 w-5 mb-2', f.color)} />
            <div className="text-sm font-medium mb-0.5">{f.title}</div>
            <div className="text-[11px] text-muted-foreground">{f.desc}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ====================================================
// 步骤 2：选择模板
// ====================================================

const TEMPLATES = [
  {
    id: 'general',
    name: '通用助手',
    desc: '全能型智能体，适合日常问答、文本处理、信息检索等通用场景',
    icon: '🤖',
    capabilities: '问答, 搜索, 写作, 分析',
  },
  {
    id: 'coder',
    name: '代码助手',
    desc: '专业编程智能体，支持代码生成、调试、重构和代码审查',
    icon: '💻',
    capabilities: '编程, 调试, 重构, 审查',
  },
  {
    id: 'researcher',
    name: '研究助手',
    desc: '深度研究智能体，擅长信息收集、文献分析和报告撰写',
    icon: '🔬',
    capabilities: '研究, 分析, 报告, 摘要',
  },
]

function TemplateStep({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  return (
    <div>
      <div className="text-center mb-4">
        <h2 className="text-lg font-bold mb-1">选择智能体模板</h2>
        <p className="text-sm text-muted-foreground">选择一个模板快速开始，之后可以随时修改</p>
      </div>
      <div className="space-y-3 max-w-md mx-auto">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            onClick={() => onSelect(t.id)}
            className={cn(
              'w-full rounded-lg border-2 p-4 text-left transition-all',
              selected === t.id
                ? 'border-emerald-500 bg-emerald-500/5'
                : 'border-border hover:border-emerald-500/50'
            )}
          >
            <div className="flex items-start gap-3">
              <span className="text-2xl">{t.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm">{t.name}</span>
                  {selected === t.id && <Check className="h-4 w-4 text-emerald-500" />}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">{t.desc}</p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {t.capabilities.split(', ').map((cap) => (
                    <Badge key={cap} variant="secondary" className="text-[9px] px-1.5 py-0">
                      {cap}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ====================================================
// 步骤 3：配置模型
// ====================================================

function ModelStep() {
  const [providers, setProviders] = useState<Array<{ id: string; name: string; hasKey: boolean }>>([])

  useEffect(() => {
    fetch('/api/settings/providers')
      .then((r) => r.json())
      .then((data) => {
        if (data.providers) {
          setProviders(data.providers.map((p: { id: string; name: string }) => ({
            ...p,
            hasKey: true,
          })))
        }
      })
      .catch(() => {})
  }, [])

  return (
    <div>
      <div className="text-center mb-4">
        <h2 className="text-lg font-bold mb-1">配置模型</h2>
        <p className="text-sm text-muted-foreground">确保至少有一个模型服务商已配置 API Key</p>
      </div>
      <div className="max-w-md mx-auto space-y-3">
        {providers.length > 0 ? (
          providers.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
              <Zap className="h-4 w-4 text-emerald-500" />
              <span className="text-sm font-medium flex-1">{p.name}</span>
              <Badge variant="outline" className="text-[10px] text-emerald-600">
                已配置
              </Badge>
            </div>
          ))
        ) : (
          <div className="text-center py-6">
            <p className="text-sm text-muted-foreground mb-2">
              未检测到已配置的模型服务商
            </p>
            <p className="text-xs text-muted-foreground">
              完成向导后，您可以在「设置 → 模型」中配置
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

// ====================================================
// 步骤 4：完成
// ====================================================

function CompleteStep({ templateName }: { templateName: string }) {
  return (
    <div className="text-center">
      <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-emerald-500/10 mb-4">
        <Check className="h-8 w-8 text-emerald-500" />
      </div>
      <h2 className="text-xl font-bold mb-2">准备就绪！</h2>
      <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
        已为您创建「{templateName}」智能体。点击下方按钮开始您的第一次对话体验。
      </p>
    </div>
  )
}

// ====================================================
// 主组件
// ====================================================

export function OnboardingWizard() {
  const { onboardingCompleted, setOnboardingCompleted, setView, setSelectedAgentId } = useAppStore()
  const [step, setStep] = useState(0)
  const [selectedTemplate, setSelectedTemplate] = useState('general')
  const [creating, setCreating] = useState(false)

  if (onboardingCompleted) return null

  const totalSteps = 4
  const templateName = TEMPLATES.find((t) => t.id === selectedTemplate)?.name || '通用助手'

  const handleComplete = async () => {
    setCreating(true)
    try {
      const data = await api<{ agent?: { id: string } }>('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: templateName,
          description: `${templateName} - 由向导自动创建`,
          type: selectedTemplate === 'coder' ? 'coder' : selectedTemplate === 'researcher' ? 'researcher' : 'assistant',
        }),
      })
      if (data.agent?.id) {
        setSelectedAgentId(data.agent.id)
      }
    } catch {
      // 创建失败不阻断向导完成：用户可在聊天页自行新建智能体
    }
    setCreating(false)
    setOnboardingCompleted(true)
    setView('chat')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="relative w-full max-w-lg mx-4 rounded-xl border border-border bg-card shadow-2xl p-6">
        {/* 关闭按钮 */}
        <button
          onClick={() => setOnboardingCompleted(true)}
          className="absolute top-4 right-4 p-1 rounded-md hover:bg-muted text-muted-foreground"
          aria-label="跳过向导"
        >
          <X className="h-4 w-4" />
        </button>

        <StepIndicator current={step} total={totalSteps} />

        <div className="min-h-[320px] flex items-center justify-center">
          {step === 0 && <WelcomeStep />}
          {step === 1 && <TemplateStep selected={selectedTemplate} onSelect={setSelectedTemplate} />}
          {step === 2 && <ModelStep />}
          {step === 3 && <CompleteStep templateName={templateName} />}
        </div>

        {/* 导航按钮 */}
        <div className="flex items-center justify-between mt-6">
          {step > 0 ? (
            <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1" />
              上一步
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setOnboardingCompleted(true)}>
              跳过
            </Button>
          )}
          {step < totalSteps - 1 ? (
            <Button size="sm" onClick={() => setStep(step + 1)}>
              下一步
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          ) : (
            <Button size="sm" onClick={handleComplete} disabled={creating}>
              {creating ? (
                <>
                  <span className="animate-spin mr-1">⏳</span>
                  创建中...
                </>
              ) : (
                <>
                  开始体验
                  <Sparkles className="h-3.5 w-3.5 ml-1" />
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
