import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Database,
  GitBranch,
  Inbox,
  KeyRound,
  Lock,
  Network,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TimerReset,
  Workflow,
  Zap,
} from 'lucide-react'
import { getBillingPlans } from '@/lib/billing'
import { toPublicPlans } from '@/lib/public-pricing'
import { getRegistrationCtaLabel, getRegistrationPolicy } from '@/lib/registration-policy'
import { PLATFORM_VERSION } from '@/lib/version'
import { cn } from '@/lib/utils'
import { getSession } from '@/lib/auth'

export const metadata: Metadata = {
  title: 'T-agent · 长期在线的个人 Agent 工作台',
  description:
    'T-agent 把对话、工具、记忆、目标与审批收进一个工作台。Personal Agent 不只回答问题，还能在授权范围内持续把任务往前推。',
  openGraph: {
    title: 'T-agent · 长期在线的个人 Agent 工作台',
    description: '对话、工具、记忆、目标与审批，一站式个人 Agent 工作台。',
    type: 'website',
  },
}

export const dynamic = 'force-dynamic'

const FEATURES = [
  {
    icon: Compass,
    title: 'Personal Agent 常驻助理',
    desc: '今日简报、长期目标、统一收件箱与主动提醒。打开就知道今天该做什么。',
    color: 'from-emerald-500 to-teal-600',
  },
  {
    icon: TimerReset,
    title: '长任务不中断',
    desc: '断点恢复、流式工具循环与人工确认，把几十分钟的任务稳稳跑完。',
    color: 'from-violet-500 to-purple-600',
  },
  {
    icon: RefreshCw,
    title: '智能路由与自动重试',
    desc: '遇到限流或服务异常自动切换模型、指数退避重试，不让一次波动毁掉整个任务。',
    color: 'from-sky-500 to-blue-600',
  },
  {
    icon: ShieldCheck,
    title: '可调授权与工具轮次',
    desc: '从逐次确认到全部放权按需切换；工具轮次可选默认、指定或不限，风险与效率自己掌控。',
    color: 'from-amber-500 to-orange-600',
  },
  {
    icon: Database,
    title: '记忆、知识与做梦',
    desc: '长期记忆、知识库检索与离线整理，让每次对话都建立在过去的工作之上。',
    color: 'from-rose-500 to-pink-600',
  },
  {
    icon: Network,
    title: '开放接入自己的模型',
    desc: 'OpenAI 兼容接口、Ollama、LM Studio、OneAPI 与 MCP 工具，成本与数据都留在自己手里。',
    color: 'from-slate-600 to-slate-800',
  },
]

const STEPS = [
  {
    icon: Target,
    title: '说清目标',
    desc: '用一句话描述你要的结果。Personal Agent 会拆解成可执行的步骤，而不是只给一段文字。',
  },
  {
    icon: Workflow,
    title: '调用工具执行',
    desc: '联网搜索、读写文件、跑代码、查知识库；每一步都有轨迹，卡住时自动重试或等待你确认。',
  },
  {
    icon: CheckCircle2,
    title: '审批并交付',
    desc: '高风险操作先等人确认，完成结果沉淀到会话、任务和记忆，下一次可以直接复用。',
  },
]

const SECURITY = [
  { icon: KeyRound, title: '数据与密钥归你', desc: '模型服务商、API Key 与工作区由你配置和掌控。' },
  { icon: Lock, title: '权限边界清晰', desc: '授权级别、工具轮次与只读账号由会话或管理员统一约束。' },
  { icon: ShieldCheck, title: '全链路可审计', desc: '任务运行、计费流水与关键操作都有可追溯记录。' },
  { icon: Zap, title: '配额透明', desc: '日/月额度与费用上限实时可见，临近上限提前提醒。' },
]

function safeFrom(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string') return null
  const target = raw.trim()
  if (!target.startsWith('/') || target.startsWith('//')) return null
  if (target.startsWith('/welcome') || target.startsWith('/pricing') || target.startsWith('/login')) return null
  return target
}

export default async function WelcomePage({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[]; invite?: string | string[] }>
}) {
  return <WelcomeContent searchParams={searchParams} />
}

async function WelcomeContent({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[]; invite?: string | string[] }>
}) {
  const params = (await searchParams) ?? {}
  const cookieStore = await cookies()
  const session = await getSession(cookieStore.get('t-agent-session')?.value)
  const from = safeFrom(params.from)
  const registration = getRegistrationPolicy()
  const registrationEnabled = registration.enabled
  const loginQuery = new URLSearchParams()
  if (from) loginQuery.set('next', from)
  const registerQuery = new URLSearchParams(loginQuery)
  registerQuery.set('mode', 'register')
  const sharedInviteRaw = Array.isArray(params.invite) ? params.invite[0] : params.invite
  const sharedInvite = (sharedInviteRaw || '').trim().toUpperCase()
  if (/^[A-Z0-9]{4,16}$/.test(sharedInvite)) registerQuery.set('invite', sharedInvite)
  if (/^[A-Z0-9]{4,16}$/.test(sharedInvite)) loginQuery.set('invite', sharedInvite)
  const loginHref = loginQuery.toString() ? `/login?${loginQuery.toString()}` : '/login'
  const registerHref = `/login?${registerQuery.toString()}`
  const primaryCtaHref = registrationEnabled ? registerHref : loginHref
  const primaryCtaLabel = registration.requiresInvite && registrationEnabled
    ? '使用邀请码开始'
    : getRegistrationCtaLabel(registration)
  const pricingParams = new URLSearchParams()
  if (from) pricingParams.set('from', from)
  if (/^[A-Z0-9]{4,16}$/.test(sharedInvite)) pricingParams.set('invite', sharedInvite)
  const pricingQuery = pricingParams.toString()
  const pricingHref = pricingQuery ? `/pricing?${pricingQuery}` : '/pricing'

  const plans = toPublicPlans(getBillingPlans())
  const paidPlans = plans.filter((plan) => !plan.isFree && plan.priceCny > 0)
  const startingPrice = paidPlans.length > 0 ? Math.min(...paidPlans.map((plan) => plan.priceCny)) : null

  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      <header className="sticky top-0 z-40 border-b border-border/50 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-3.5">
          <Link href="/welcome" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <span className="text-sm font-semibold tracking-tight">T-agent</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            <a href="#capabilities" className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              产品能力
            </a>
            <a href="#workflow" className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              工作方式
            </a>
            <a href="#security" className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              安全与配额
            </a>
            <Link href={pricingHref} className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              定价
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href={loginHref}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              登录
            </Link>
            <Link
              href={primaryCtaHref}
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm shadow-emerald-500/20 transition-opacity hover:opacity-90"
            >
              {primaryCtaLabel}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute -left-28 top-0 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" />
          <div className="pointer-events-none absolute -right-28 top-24 h-80 w-80 rounded-full bg-violet-500/10 blur-3xl" />
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-5 pb-16 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-20">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <Sparkles className="h-3 w-3" />
                从对话到交付 · Personal Agent 工作台
              </span>
              <h1 className="mt-5 text-4xl font-semibold leading-[1.15] tracking-tight sm:text-5xl">
                给你的 AI
                <span className="bg-gradient-to-r from-emerald-500 to-teal-600 bg-clip-text text-transparent"> 一个长期岗位</span>
              </h1>
              <p className="mt-5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                T-agent 把对话、工具、记忆、目标与审批收进一个工作台。它不只回答问题，还能在授权范围内持续把任务往前推。
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href={primaryCtaHref}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-emerald-500/20 transition-opacity hover:opacity-90"
                >
                  {getRegistrationCtaLabel(registration)}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={pricingHref}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-5 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
                >
                  查看定价
                  {startingPrice !== null && (
                    <span className="text-xs font-normal text-muted-foreground">¥{startingPrice} 起</span>
                  )}
                </Link>
              </div>
              <div className="mt-8 grid max-w-lg grid-cols-3 gap-4 border-t border-border/50 pt-5">
                <div>
                  <div className="text-lg font-semibold tracking-tight">6+</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">预置智能体角色</div>
                </div>
                <div>
                  <div className="text-lg font-semibold tracking-tight">7×24</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">持续任务与主动提醒</div>
                </div>
                <div>
                  <div className="text-lg font-semibold tracking-tight">自托管</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">模型与数据可自控</div>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-emerald-500/10 via-transparent to-violet-500/10 blur-xl" />
              <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl shadow-slate-900/10">
                <div className="flex items-center gap-1.5 border-b border-border/60 bg-muted/40 px-3 py-2">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span className="ml-2 truncate text-[10px] text-muted-foreground">Atlas · 竞品调研与周报</span>
                </div>
                <div className="grid grid-cols-[1fr_168px]">
                  <div className="space-y-2.5 p-3">
                    <div className="ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2 text-[11px] leading-relaxed text-white">
                      帮我调研三家竞品的定价策略，整理成周报并生成对比表
                    </div>
                    <div className="max-w-[92%] rounded-xl rounded-bl-sm border border-border/60 bg-background px-3 py-2 text-[11px] leading-relaxed">
                      <div className="flex items-center gap-1.5 font-medium">
                        <Bot className="h-3 w-3 text-emerald-500" />
                        已拆解为 4 个步骤
                      </div>
                      <div className="mt-1.5 space-y-1 text-muted-foreground">
                        <div className="flex items-center gap-1"><Check className="h-2.5 w-2.5 text-emerald-500" />检索竞品公开定价页</div>
                        <div className="flex items-center gap-1"><Check className="h-2.5 w-2.5 text-emerald-500" />提取套餐额度与价格</div>
                        <div className="flex items-center gap-1"><Search className="h-2.5 w-2.5 text-sky-500" />补充第三方评测信息</div>
                        <div className="flex items-center gap-1"><RefreshCw className="h-2.5 w-2.5 text-amber-500" />整理对比表并撰写周报</div>
                      </div>
                    </div>
                    <div className="max-w-[92%] rounded-xl border border-sky-500/25 bg-sky-500/5 p-2.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                        <Search className="h-3 w-3" />
                        web_search · 已完成
                      </div>
                      <div className="mt-1 text-[10px] text-muted-foreground">命中 3 个定价页、2 篇评测，已去重合并</div>
                    </div>
                    <div className="max-w-[92%] rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                        <ShieldCheck className="h-3 w-3" />
                        等待确认：写入工作区周报.md
                      </div>
                      <div className="mt-1.5 flex gap-1.5">
                        <span className="rounded-md bg-emerald-500 px-2 py-0.5 text-[9px] text-white">允许</span>
                        <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[9px]">调整</span>
                      </div>
                    </div>
                  </div>
                  <div className="hidden border-l border-border/60 bg-muted/20 p-2.5 sm:block">
                    <div className="flex items-center gap-1 text-[10px] font-medium">
                      <Compass className="h-3 w-3 text-emerald-500" />
                      Personal
                    </div>
                    <div className="mt-2 rounded-lg border border-border/60 bg-background p-2">
                      <div className="text-[9px] text-muted-foreground">今日重点</div>
                      <div className="mt-1 text-[10px] font-medium leading-snug">竞品周报 · 下午 4 点前交付</div>
                    </div>
                    <div className="mt-2 rounded-lg border border-border/60 bg-background p-2">
                      <div className="flex items-center gap-1 text-[9px] text-muted-foreground"><Target className="h-2.5 w-2.5" />长期目标</div>
                      <div className="mt-1 text-[10px] font-medium">Q3 增长方案</div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500" />
                      </div>
                    </div>
                    <div className="mt-2 rounded-lg border border-border/60 bg-background p-2">
                      <div className="flex items-center gap-1 text-[9px] text-muted-foreground"><Inbox className="h-2.5 w-2.5" />收件箱</div>
                      <div className="mt-1 text-[10px]">2 条待处理</div>
                    </div>
                    <div className="mt-2 flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-1.5 text-[9px] text-emerald-700 dark:text-emerald-300">
                      <Zap className="h-2.5 w-2.5" />
                      任务进度已保存
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="capabilities" className="border-t border-border/50 bg-muted/20 py-16">
          <div className="mx-auto w-full max-w-6xl px-5">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">不是更会聊天，而是更能把事情做完</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                从一条消息开始，到工具执行、人工审批、结果沉淀，T-agent 把个人 Agent 需要的环节都做进了同一个工作台。
              </p>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => {
                const Icon = feature.icon
                return (
                  <div
                    key={feature.title}
                    className="rounded-2xl border border-border/60 bg-background/80 p-5 transition-shadow hover:shadow-lg hover:shadow-emerald-500/5"
                  >
                    <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm', feature.color)}>
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <h3 className="mt-3.5 text-sm font-semibold">{feature.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{feature.desc}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section id="workflow" className="py-16">
          <div className="mx-auto w-full max-w-6xl px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                  <GitBranch className="h-3.5 w-3.5" />
                  How it works
                </span>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">从目标到交付，只需三步</h2>
              </div>
              {registrationEnabled && (
                <Link href={registerHref} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400">
                  现在开始第一个任务
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
            <div className="mt-8 grid gap-3 md:grid-cols-3">
              {STEPS.map((step, index) => {
                const Icon = step.icon
                return (
                  <div key={step.title} className="relative rounded-2xl border border-border/60 bg-background/80 p-5">
                    <div className="flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-300">
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      <span className="text-2xl font-semibold text-muted-foreground/20">0{index + 1}</span>
                    </div>
                    <h3 className="mt-3.5 text-sm font-semibold">{step.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{step.desc}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section id="security" className="border-y border-border/50 bg-gradient-to-br from-emerald-500/5 via-background to-violet-500/5 py-16">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Security & Control
              </span>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">能力越强，边界越要清楚</h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                每个会话都可以单独设置授权级别与工具轮次。你可以从逐次确认开始，随着信任建立再逐步放权，而不是一开始就交出全部控制权。
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {['逐次确认', '异常确认', '仅审计', '全部放权'].map((label, index) => (
                  <span
                    key={label}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px]',
                      index === 0
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-border bg-background text-muted-foreground'
                    )}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {SECURITY.map((item) => {
                const Icon = item.icon
                return (
                  <div key={item.title} className="rounded-2xl border border-border/60 bg-background/80 p-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="mt-3 text-xs font-semibold">{item.title}</h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{item.desc}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto w-full max-w-6xl px-5">
            <div className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/12 via-background to-teal-500/8 p-8 text-center sm:p-12">
              <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl" />
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
                <Sparkles className="h-5.5 w-5.5" />
              </span>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">把下一件事交给 T-agent</h2>
              <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                接入自己的模型服务商，创建 Personal Agent，用一个真实任务检验它能不能交付。
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href={primaryCtaHref}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-emerald-500/20 transition-opacity hover:opacity-90"
                >
                  {primaryCtaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={pricingHref}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-5 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
                >
                  比较套餐
                </Link>
              </div>
              <p className="mt-4 text-[11px] text-muted-foreground">
                {plans.length > 0
                  ? `已配置 ${plans.length} 个套餐 · 随时升级 · 数据可自托管`
                  : '支持自有模型接入 · 数据可自托管'}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/50 py-7">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 px-5 text-[11px] text-muted-foreground sm:flex-row">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
              <Sparkles className="h-3 w-3" />
            </span>
            T-agent · {PLATFORM_VERSION}
          </div>
          <div className="flex items-center gap-4">
            <Link href={pricingHref} className="hover:text-foreground">定价</Link>
            <Link href={loginHref} className="hover:text-foreground">登录</Link>
            {session?.role === 'admin' && <Link href="/api/openapi.json" className="hover:text-foreground">API</Link>}
          </div>
        </div>
      </footer>
    </div>
  )
}
