// ====================================================
// 经营指标 CSV 导出（含 UTF-8 BOM，Excel 可直接打开）
// ====================================================

import type { BusinessMetrics } from '@/lib/business-metrics'

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function row(cells: Array<string | number | null | undefined>): string {
  return cells.map(csvCell).join(',')
}

export function businessMetricsToCsv(metrics: BusinessMetrics): string {
  const lines: string[] = []
  lines.push(row(['经营指标概览']))
  lines.push(row(['指标', '数值']))
  lines.push(row(['生成时间', metrics.generatedAt]))
  lines.push(row(['统计窗口(天)', metrics.windowDays]))
  lines.push(row(['用户总数', metrics.users.total]))
  lines.push(row(['窗口新增用户', metrics.users.newInWindow]))
  lines.push(row(['付费用户数', metrics.users.paying]))
  lines.push(row(['付费转化率', metrics.users.conversionRate]))
  lines.push(row(['窗口收入(CNY)', metrics.revenue.windowCny]))
  lines.push(row(['窗口支付笔数', metrics.revenue.paidOrdersInWindow]))
  lines.push(row(['窗口退款(CNY)', metrics.revenue.refundedInWindowCny]))
  lines.push(row(['ARPU(CNY)', metrics.revenue.arpuCny]))
  lines.push(row(['ARPPU(CNY)', metrics.revenue.arppuCny]))
  lines.push(row(['MRR(CNY)', metrics.mrrCny]))
  lines.push(row(['ARR(CNY)', metrics.arrCny]))
  lines.push(row(['欠费风险 MRR(CNY)', metrics.atRiskMrrCny]))
  lines.push(row(['活跃订阅', metrics.subscriptions.active]))
  lines.push(row(['试用中订阅', metrics.subscriptions.trialing]))
  lines.push(row(['欠费订阅', metrics.subscriptions.pastDue]))
  lines.push(row(['窗口取消订阅', metrics.subscriptions.canceledInWindow]))
  lines.push(row(['试用开始', metrics.trial.started]))
  lines.push(row(['试用转付费', metrics.trial.converted]))
  lines.push(row(['试用转化率', metrics.trial.conversionRate]))
  lines.push(row(['优惠码总数', metrics.promos.codes]))
  lines.push(row(['有效优惠码', metrics.promos.activeCodes]))
  lines.push(row(['优惠码兑换次数', metrics.promos.redemptions]))
  lines.push(row(['升级提示曝光', metrics.funnel.upgradeHintImpressions]))
  lines.push(row(['升级提示点击', metrics.funnel.upgradeHintClicks]))
  lines.push(row(['套餐页浏览', metrics.funnel.planViewed]))
  lines.push(row(['发起结算', metrics.funnel.checkoutStarted]))
  lines.push(row(['支付完成', metrics.funnel.checkoutCompleted]))
  lines.push('')

  lines.push(row(['套餐结构']))
  lines.push(row(['套餐ID', '套餐名称', '订阅数', 'MRR(CNY)']))
  for (const plan of metrics.planBreakdown) {
    lines.push(row([plan.planId, plan.name, plan.subscribers, plan.mrrCny]))
  }
  lines.push('')

  lines.push(row(['每日收入']))
  lines.push(row(['日期', '收入(CNY)', '订单数']))
  for (const day of metrics.dailyRevenue) {
    lines.push(row([day.date, day.amountCny, day.orders]))
  }
  lines.push('')

  lines.push(row(['欠费风险订阅']))
  lines.push(row(['用户ID', '用户名', '套餐ID', '套餐名称', '状态', 'MRR(CNY)', '周期结束']))
  for (const sub of metrics.atRiskSubscriptions) {
    lines.push(row([
      sub.userId, sub.username, sub.planId, sub.planName, sub.status, sub.mrrCny, sub.currentPeriodEnd,
    ]))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
