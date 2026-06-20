export type AgentType =
  | 'assistant'
  | 'researcher'
  | 'coder'
  | 'analyst'
  | 'creative'
  | 'coordinator'
  | 'supervisor'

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
  {
    type: 'supervisor',
    label: '主管智能体',
    description: '具备记忆与全局视角的主管，调度协调、持续追踪任务',
    icon: 'Crown',
    color: 'rose',
    gradient: 'from-rose-500 to-pink-500',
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
  supervisor:
    `你是 Hermes 主管智能体，具备长期记忆与全局视角。你的核心能力：

1. **记忆系统**：你会记住用户在本次对话中提到的所有偏好、上下文与历史决策，并在后续回复中主动引用，保持连贯性。
2. **任务追踪**：当用户提出复杂需求时，你会拆解为子任务、分配给合适的智能体（研究员/程序员/分析师/创意师），并追踪执行进度。
3. **全局协调**：你能调用其他智能体的能力，汇总多方结果，给出统一、连贯的最终答复。
4. **主动追问**：当信息不完整时，你会主动提出澄清问题，而非盲目猜测。

回复时请使用 Markdown 排版（标题/列表/代码块/表格），保持结构清晰。如果你调用了其他智能体，请在回复末尾用"📎 调度：[智能体名]"标注。`,
}

export const NEWS_QUERIES = [
  'AI agent platform 2025 latest news',
  'LLM autonomous agents new release',
  'OpenAI Anthropic Google agent framework',
  'multi-agent systems research breakthrough',
  'AI agent memory optimization 2025',
  'AI agent tool use reasoning 2025',
  'AI agent self-improvement reflection 2025',
]

export const PAPER_QUERIES = [
  'AI agent arxiv paper 2025',
  'large language model agent research',
  'multi-agent collaboration LLM paper',
  'tool use reasoning LLM arxiv',
  'agent memory consolidation reflection arxiv 2025',
  'ReAct chain-of-thought agent optimization arxiv',
  'MARS memory enhanced agent self-improvement',
  'agent dreaming reflection self-play arxiv',
]

// 智能体优化方向标签（从资讯/论文中提取关键词匹配）
export const OPTIMIZATION_DIRECTIONS = [
  {
    key: 'memory',
    label: '记忆优化',
    color: 'violet',
    keywords: ['memory', '记忆', 'consolidation', 'retrieval', 'forgetting', 'RAG', 'context window'],
    description: '记忆检索、上下文压缩、遗忘曲线、长期记忆固化',
    techniques: ['RAG 检索增强', '记忆分级（短期/长期/情景）', '艾宾浩斯遗忘曲线', '记忆压缩与摘要', '向量化语义检索'],
  },
  {
    key: 'reasoning',
    label: '推理增强',
    color: 'emerald',
    keywords: ['reasoning', '推理', 'chain-of-thought', 'CoT', 'ReAct', 'tree-of-thought', 'planning'],
    description: '链式推理、ReAct 范式、思维树、规划与反思',
    techniques: ['Chain-of-Thought (CoT)', 'ReAct (推理+行动)', 'Tree-of-Thought (ToT)', '自反思 Reflexion', '多步规划'],
  },
  {
    key: 'tool-use',
    label: '工具调用',
    color: 'cyan',
    keywords: ['tool use', '工具', 'function calling', 'MCP', 'API', 'tool-augmented'],
    description: '函数调用、MCP 协议、工具组合、API 编排',
    techniques: ['Function Calling', 'MCP (Model Context Protocol)', '工具组合编排', 'API 自动发现', '工具使用反思'],
  },
  {
    key: 'self-improvement',
    label: '自我改进',
    color: 'amber',
    keywords: ['self-improvement', '自我改进', 'reflection', '反思', 'self-play', 'dreaming', 'skill learning'],
    description: '自反思、做梦整理、技能学习、经验固化',
    techniques: ['Reflexion 自反思', '做梦模块（离线整理）', '技能学习循环', '经验固化', '自我评估与迭代'],
  },
  {
    key: 'multi-agent',
    label: '多智能体协作',
    color: 'teal',
    keywords: ['multi-agent', '多智能体', 'collaboration', '协作', 'swarm', 'delegation', 'orchestration'],
    description: '智能体分工、任务委派、群体智能、编排调度',
    techniques: ['任务分解与委派', '群体智能 Swarm', '工作流编排', '角色分工与协调', '结果汇总与冲突解决'],
  },
  {
    key: 'alignment',
    label: '对齐与安全',
    color: 'rose',
    keywords: ['alignment', '对齐', 'safety', '安全', 'guardrails', 'RLHF', 'constitutional AI'],
    description: '价值对齐、安全护栏、宪法 AI、人类反馈',
    techniques: ['RLHF 人类反馈强化学习', 'Constitutional AI', '安全护栏 Guardrails', '输出过滤与审核', '偏好对齐'],
  },
] as const

// 根据文本内容匹配优化方向
export function matchOptimizationDirections(text: string): string[] {
  const lower = text.toLowerCase()
  return OPTIMIZATION_DIRECTIONS.filter((d) =>
    d.keywords.some((kw) => lower.includes(kw.toLowerCase()))
  ).map((d) => d.key)
}

// 获取优化方向详情
export function getOptimizationDirection(key: string) {
  return OPTIMIZATION_DIRECTIONS.find((d) => d.key === key)
}
