// 聊天视图共享常量与工具函数

import {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
  Radar,
  UserRound,
} from 'lucide-react'
import type { AgentType } from '@/lib/agents'

// ---------- 图标映射 ----------
export const TYPE_ICON_MAP: Record<string, typeof Bot> = {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Crown,
  Radar,
  UserRound,
}

// ---------- 建议提示词 ----------
export const SUGGESTIONS: Record<AgentType, string[]> = {
  assistant: ['帮我规划今天的工作清单', '用通俗的话解释一下量子计算', '写一段简洁的自我介绍'],
  researcher: ['近一年 LLM Agent 有哪些关键进展？', '对比 ReAct 与 Tree-of-Thought', '推荐 5 篇多智能体协作论文'],
  coder: ['用 TypeScript 写一个防抖函数', '解释 React useEffect 闭包陷阱', '帮我重构这段回调地狱代码'],
  analyst: ['分析近 14 天运行趋势', '哪些智能体成功率最低？', '给出本周任务完成率洞察'],
  creative: ['为一款智能体平台写 slogan', '构思 3 个产品宣传文案', '设计一个 hero banner 概念'],
  coordinator: ['拆解"上线一个新功能"为子任务', '协调多个智能体完成周报', '规划下一次产品发布流程'],
  supervisor: ['帮我规划一个完整的智能体项目，并记住我的偏好', '协调多个智能体帮我调研并总结多智能体系统', '追踪我的任务进度，主动提醒未完成项'],
  personal: ['生成今天的个人简报', '记住我偏好简洁直接的回复', '今晚 8 点提醒我复盘本周目标'],
  pi: ['帮我分析并优化自身的行为模式', '回顾最近的对话并提炼改进点', '生成一份人格进化报告'],
  hunter: ['生成今天的 AI 日报', '查看最近一周的 AI 论文', '分析本周 AI 行业趋势'],
}

// ---------- 时间格式化 ----------
export { formatTime } from '@/lib/utils'
