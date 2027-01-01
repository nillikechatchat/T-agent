import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import {
  ArrowRight,
  Bot,
  Check,
  Compass,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'
import { getBillingPlans, getDefaultBillingPlan } from '@/lib/billing'
import { formatTokenQuota, toPublicPlans } from '@/lib/public-pricing'
import { getRegistrationCtaLabel, getRegistrationPolicy } from '@/lib/registration-policy'
import { getSession } from '@/lib/auth'
import { PLATFORM_VERSION } from '@/lib/version'
import { cn } from '@/lib/utils'

export const metadata: Metadata = {
  title: '套餐定价 · T-agent',
  description: 'T-agent 个人 Agent 工作台套餐与价格，按需选择适合你的方案。',
  openGraph: {
    title: '套餐定价 · T-agent',
    description: '透明定价、随时升级：从免费体验到长期在线 Personal Agent 工作台。',
    type: 'website',
  },
}

export const dynamic = 'force-dynamic'

const CAPABILITIES = [
  {
    icon: Bot,
    title: '多智能体协作',
    desc: '内置个人助理、研究员、工程师、协调者等角色，支持群聊协作与工具调用。',
  },
  {
    icon: Compass,
    title: 'Personal Agent',
    desc: '今日简报、长期目标推进、统一收件箱与主动提醒，把助手变成日常工作台。',
  },
  {
    icon: ShieldCheck,
    title: '可控授权与配额',
    desc: '按会话选择授权级别与工具轮次，用量配额透明，团队与个人都可安心使用。',
  },
]

const FAQS = [
  {
    q: '可以随时升级或降级套餐吗？',
    a: '可以。升级后立即可用更高额度；周期末取消订阅会在当前周期结束后生效，期间继续保留已购权益。',
  },
  {
    q: '额度用完了会怎样？',
    a: '临近上限时系统会提前提醒；额度耗尽后任务会暂停并保留上下文，升级套餐即可继续，不会丢失已有对话与目标进度。',
  },
  {
    q: '支持哪些支付方式？',
    a: '根据部署配置，支持 Stripe 订阅、支付宝当面付与微信支付 Native，付款完成后自动开通对应套餐。',
  },
  {
    q: '可以接入自己的模型吗？',
    a: '可以。支持 OpenAI 兼容服务商、Ollama、LM Studio 与 OneAPI 等本地或中转接口，并可设置自定义模型价格。',
  },
]

function safeNextTarget(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string') return null
  const target = raw.trim()
  if (!target.startsWith('/') || target.startsWith('//')) return null
  if (target.startsWith('/pricing')) return null
  return target
}

export default async function PricingPage({
  searchParams,
}: {
  searchParams?: Promise<{ from?: string | string[]; invite?: string | string[] }>
}) {
  const plans = getBillingPlans()
  const defaultPlan = getDefaultBillingPlan()
  const plansConfigured = plans.length > 0
  const publicPlans = toPublicPlans(plans, { defaultPlanId: defaultPlan?.id ?? null })
  const registration = getRegistrationPolicy()
  const registrationEnabled = registration.enabled
  const params = (await searchParams) ?? {}
  const nextTarget = safeNextTarget(params.from)
  const cookieStore = await cookies()
  const session = await getSession(cookieStore.get('t-agent-session')?.value)
  const authenticated = Boolean(session)
  const loginParams = new URLSearchParams()
  if (registrationEnabled) loginParams.set('mode', 'register')
  if (nextTarget) loginParams.set('next', nextTarget)
  const sharedInviteRaw = Array.isArray(params.invite) ? params.invite[0] : params.invite
  const sharedInvite = (sharedInviteRaw || '').trim().toUpperCase()
  if (registrationEnabled && /^[A-Z0-9]{4,16}$/.test(sharedInvite)) {
    loginParams.set('invite', sharedInvite)
  }
  const query = loginParams.toString()
  const ctaHref = query ? `/login?${query}` : '/login'
  const workspaceHref = nextTarget ? `/?view=plans&next=${encodeURIComponent(nextTarget)}` : '/?view=plans'
  const plainLoginParams = new URLSearchParams()
  if (nextTarget) plainLoginParams.set('next', nextTarget)
  if (registrationEnabled && /^[A-Z0-9]{4,16}$/.test(sharedInvite)) {
    plainLoginParams.set('invite', sharedInvite)
  }
  const plainLoginQuery = plainLoginParams.toString()
  const plainLoginHref = plainLoginQuery ? `/login?${plainLoginQuery}` : '/login'
  const ctaLabel = authenticated ? '进入套餐中心' : getRegistrationCtaLabel(registration)
  const planActionHref = authenticated ? workspaceHref : ctaHref

  return (
    <div className="min-h-screen bg-gradient-to-b from-background via-background to-emerald-500/5">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/welcome" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <span className="text-sm font-semibold tracking-tight">T-agent</span>
        </Link>
        <nav className="flex items-center gap-2">
          <Link
            href="/welcome"
            className="hidden rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
          >
            产品首页
          </Link>
          <Link
            href={plainLoginHref}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            登录
          </Link>
          <Link
            href={ctaHref}
            className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-emerald-500/20 transition-opacity hover:opacity-90"
          >
            {ctaLabel}
          </Link>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 pb-20">
        <section className="py-12 text-center sm:py-16">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            <Zap className="h-3 w-3" />
            透明定价 · 随时升级
          </span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
            选择适合你的 <span className="bg-gradient-to-r from-emerald-500 to-teal-600 bg-clip-text text-transparent">T-agent</span> 方案
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
            从第一次对话到长期目标推进，按你的使用强度选择套餐。所有方案都支持多模型接入与完整的工具生态。
          </p>
        </section>

        {!plansConfigured && (
          <div className="mx-auto mb-4 max-w-2xl rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-2.5 text-center text-[11px] text-muted-foreground">
            当前部署使用默认体验额度，登录即可开始对话与 Personal Agent；正式订阅套餐可在部署中配置{' '}
            <code className="rounded bg-muted px-1 py-0.5">BILLING_PLANS</code> 后展示。
          </div>
        )}
        <section
            className={cn(
              'grid gap-4',
              publicPlans.length === 1
                ? 'mx-auto max-w-md grid-cols-1'
                : publicPlans.length === 2
                  ? 'mx-auto max-w-3xl grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            )}
          >
            {publicPlans.map((plan) => (
              <div
                key={plan.id}
                className={cn(
                  'relative flex flex-col rounded-2xl border bg-background/80 p-5 transition-shadow hover:shadow-lg hover:shadow-emerald-500/5',
                  plan.isDefault
                    ? 'border-emerald-500/40 shadow-lg shadow-emerald-500/5'
                    : 'border-border/60'
                )}
              >
                {plan.isDefault && (
                  <span className="absolute -top-2.5 left-5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 px-2.5 py-0.5 text-[10px] font-medium text-white shadow-sm">
                    推荐方案
                  </span>
                )}
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">{plan.name}</h2>
                  {plan.trialDays > 0 && (
                    <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-600 dark:text-violet-300">
                      试用 {plan.trialDays} 天
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  {plan.isFree ? (
                    <span className="text-3xl font-semibold tracking-tight">免费</span>
                  ) : (
                    <>
                      <span className="text-sm text-muted-foreground">¥</span>
                      <span className="text-3xl font-semibold tracking-tight">{plan.priceCny}</span>
                      <span className="text-xs text-muted-foreground">/ 月</span>
                    </>
                  )}
                </div>
                <ul className="mt-5 flex-1 space-y-2.5 text-xs">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    每日额度：{formatTokenQuota(plan.dailyTokenLimit)}
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    每月额度：{formatTokenQuota(plan.monthlyTokenLimit)}
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    {plan.dailyCostLimit > 0
                      ? `每日费用上限：¥${plan.dailyCostLimit}`
                      : '每日费用：不限'}
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    多模型接入与全部智能体能力
                  </li>
                </ul>
                <Link
            href={planActionHref}
                  className={cn(
                    'mt-5 inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-opacity hover:opacity-90',
                    plan.isDefault
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/20'
                      : 'border border-border bg-background text-foreground hover:bg-muted'
                  )}
                >
            {authenticated
              ? plan.isFree
                ? '进入工作台'
                : plan.purchasable
                  ? '立即订阅'
                  : '联系管理员'
              : plan.isFree
                ? ctaLabel
                : plan.purchasable
                  ? '登录后订阅'
                  : '登录咨询'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </section>

        <section className="mt-16">
          <h2 className="text-center text-lg font-semibold tracking-tight">每个方案都包含完整能力</h2>
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.title} className="rounded-2xl border border-border/60 bg-background/70 p-5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-300">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <h3 className="mt-3 text-sm font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
                </div>
              )
            })}
          </div>
        </section>

        {publicPlans.length > 1 && (
          <section className="mt-16">
            <h2 className="text-center text-lg font-semibold tracking-tight">套餐对比</h2>
            <div className="mt-6 overflow-x-auto rounded-2xl border border-border/60 bg-background/70">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border/60">
                    <th className="px-4 py-3 font-medium text-muted-foreground">能力</th>
                    {publicPlans.map((plan) => (
                      <th key={plan.id} className="px-4 py-3 font-semibold">
                        {plan.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  <tr>
                    <td className="px-4 py-3 text-muted-foreground">每月价格</td>
                    {publicPlans.map((plan) => (
                      <td key={plan.id} className="px-4 py-3 font-medium">
                        {plan.isFree ? '免费' : `¥${plan.priceCny} / 月`}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-muted-foreground">每日 token 额度</td>
                    {publicPlans.map((plan) => (
                      <td key={plan.id} className="px-4 py-3">{formatTokenQuota(plan.dailyTokenLimit)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-muted-foreground">每月 token 额度</td>
                    {publicPlans.map((plan) => (
                      <td key={plan.id} className="px-4 py-3">{formatTokenQuota(plan.monthlyTokenLimit)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-muted-foreground">每日费用上限</td>
                    {publicPlans.map((plan) => (
                      <td key={plan.id} className="px-4 py-3">
                        {plan.dailyCostLimit > 0 ? `¥${plan.dailyCostLimit}` : '不限'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-muted-foreground">免费试用</td>
                    {publicPlans.map((plan) => (
                      <td key={plan.id} className="px-4 py-3">
                        {plan.trialDays > 0 ? `${plan.trialDays} 天` : '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="mt-16">
          <h2 className="flex items-center justify-center gap-2 text-center text-lg font-semibold tracking-tight">
            <HelpCircle className="h-4.5 w-4.5 text-emerald-500" />
            常见问题
          </h2>
          <div className="mx-auto mt-6 grid max-w-4xl gap-3 sm:grid-cols-2">
            {FAQS.map((item) => (
              <div key={item.q} className="rounded-2xl border border-border/60 bg-background/70 p-4">
                <h3 className="text-xs font-semibold">{item.q}</h3>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-16 rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-background to-teal-500/5 p-7 text-center">
          <h2 className="text-lg font-semibold tracking-tight">准备好让 AI 真正帮你做事了吗？</h2>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted-foreground">
            登录后即可配置模型服务商，创建你的 Personal Agent，开始第一个可执行的任务。
          </p>
          <Link
            href={planActionHref}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2.5 text-xs font-medium text-white shadow-lg shadow-emerald-500/20 transition-opacity hover:opacity-90"
          >
            {ctaLabel}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </main>

      <footer className="border-t border-border/50 py-6 text-center text-[11px] text-muted-foreground">
        T-agent · {PLATFORM_VERSION}
      </footer>
    </div>
  )
}
