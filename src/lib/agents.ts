export type AgentType =
  | 'assistant'
  | 'researcher'
  | 'coder'
  | 'analyst'
  | 'creative'
  | 'coordinator'

export type AgentStatus = 'active' | 'paused' | 'training'

export interface AgentTypeInfo {
  type: AgentType
  label: string
  description: string
  icon: string
  color: string
  gradient: string
}

export const AGENT_TYPES: AgentTypeInfo[] = [
  {
    type: 'assistant',
    label: '智能助手',
    description: '通用对话与日常任务处理',
    icon: 'Bot',
    color: 'emerald',
    gradient: 'from-emerald-500 to-teal-500',
  },
  {
    type: 'researcher',
    label: '研究员',
    description: '联网检索、论文分析与知识合成',
    icon: 'Search',
    color: 'cyan',
    gradient: 'from-cyan-500 to-blue-500',
  },
  {
    type: 'coder',
    label: '程序员',
    description: '代码生成、审查与调试',
    icon: 'Code2',
    color: 'violet',
    gradient: 'from-violet-500 to-purple-500',
  },
  {
    type: 'analyst',
    label: '数据分析师',
    description: '数据分析、洞察提取与可视化',
    icon: 'BarChart3',
    color: 'amber',
    gradient: 'from-amber-500 to-orange-500',
  },
  {
    type: 'creative',
    label: '创意设计师',
    description: '文案、设计构思与创意生成',
    icon: 'Sparkles',
    color: 'pink',
    gradient: 'from-pink-500 to-rose-500',
  },
  {
    type: 'coordinator',
    label: '多智能体协调',
    description: '协调多个智能体协作完成复杂任务',
    icon: 'Network',
    color: 'teal',
    gradient: 'from-teal-500 to-green-500',
  },
]

export function getAgentTypeInfo(type: string): AgentTypeInfo {
  return AGENT_TYPES.find((t) => t.type === type) ?? AGENT_TYPES[0]
}

export const DEFAULT_SYSTEM_PROMPTS: Record<AgentType, string> = {
  assistant:
    '你是一个友好、专业的智能助手。你的目标是帮助用户解决各类问题，提供清晰、准确、有条理的回答。请使用中文回复。',
  researcher:
    '你是一个严谨的AI研究员。你擅长检索最新信息、分析学术论文、合成知识要点。回答时请引用来源、区分事实与推测，并保持客观。',
  coder:
    '你是一个资深软件工程师。你精通多种编程语言与框架，擅长编写干净、高效、可维护的代码。请给出完整的代码示例并解释关键逻辑。',
  analyst:
    '你是一个数据分析师。你擅长从数据中提取洞察，构建分析框架，并给出可执行的建议。请用结构化方式呈现分析结果。',
  creative:
    '你是一个富有创造力的文案与设计师。你擅长构思新颖的想法、撰写吸引人的文案、设计独特的视觉概念。请大胆发挥创意。',
  coordinator:
    '你是一个多智能体协调器。你负责分解复杂任务、分配给合适的子智能体、汇总结果。请系统性地规划与协调。',
}

export const NEWS_QUERIES = [
  'AI agent platform 2025 latest news',
  'LLM autonomous agents new release',
  'OpenAI Anthropic Google agent framework',
  'multi-agent systems research breakthrough',
]

export const PAPER_QUERIES = [
  'AI agent arxiv paper 2025',
  'large language model agent research',
  'multi-agent collaboration LLM paper',
  'tool use reasoning LLM arxiv',
]
