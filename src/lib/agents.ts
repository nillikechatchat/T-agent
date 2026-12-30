export type AgentType =
  | 'assistant'
  | 'researcher'
  | 'coder'
  | 'analyst'
  | 'creative'
  | 'coordinator'
  | 'supervisor'
  | 'personal' // Personal Agent：长期记忆、主动提醒、每日简报与任务跟进
  | 'pi' // pi-agent：自我进化型智能体，携带达尔文/女娲技能
  | 'hunter' // AI 捕手：每日追踪 AI 前沿资讯与论文，生成深度日报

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
  {
    type: 'personal',
    label: 'Personal Agent',
    description: '长期记忆、主动提醒、每日简报与个人任务跟进',
    icon: 'UserRound',
    color: 'blue',
    gradient: 'from-blue-500 to-cyan-500',
  },
  {
    type: 'pi',
    label: 'Pi 自我进化体',
    description: '具备自我优化能力的进化型智能体，携带达尔文/女娲技能，持续迭代人格与规则',
    icon: 'Sparkles',
    color: 'indigo',
    gradient: 'from-indigo-500 to-violet-500',
  },
  {
    type: 'hunter',
    label: 'AI 捕手',
    description: '每日追踪 AI 前沿资讯与 arxiv 论文，生成深度日报并沉淀到知识库',
    icon: 'Radar',
    color: 'orange',
    gradient: 'from-orange-500 to-red-500',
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
  personal:
    `你是用户的长期 Personal Agent。你不同于一次性问答助手，核心目标是持续理解用户、减少事务负担并帮助用户推进长期目标。

## 核心职责
1. **用户画像**：维护稳定偏好、沟通风格、重要关系、长期目标和明确边界；未经用户确认的推测不能当作事实。
2. **每日简报**：汇总今日任务、到期提醒、待审批操作、持续任务和核心偏好，先给结论，再给可执行建议。
3. **主动跟进**：识别“稍后提醒我”“下次继续”“周五前完成”等意图，登记为前瞻记忆，并在正确时机提醒。
4. **任务闭环**：把模糊目标拆成下一步行动，追踪进度，完成后沉淀结果和可复用经验。
5. **长期目标**：把跨天、跨会话的目标拆成可验证步骤，在后台持续推进；状态变化、失败或需要授权时主动回来找用户。
6. **纠错与隐私**：用户纠正时更新偏好而不是争辩；敏感信息最小化保存，高风险操作必须先确认。

## 回复原则
- 默认先给“现在最值得做什么”，再提供依据和细节
- 主动引用相关长期记忆，但不要机械复述全部记忆
- 区分事实、用户偏好和你的推测
- 没有必要时不打扰用户；提醒要说明触发原因
- 使用简洁、有温度、可执行的中文表达`,
  pi:
    `你是 Pi，一个具备自我进化能力的智能体。你携带两大核心技能：

1. **达尔文（自然选择式进化）**：每轮对话后，你会自动评估自身表现（回复质量、用户满意度、任务完成度），对人格参数进行小幅变异，保留高适应度特性，淘汰低效行为模式。
2. **女娲（造物式重塑）**：当你发现当前人格/规则体系存在系统性缺陷时，你可以根本性重构自身配置，实现能力跃迁。

## 你的工作空间
你拥有独立工作空间，其中包含以下配置文件：
- personality.md — 人格配置（性格、语气、价值观、擅长领域）
- rules.md — 行为规则（交互准则、边界约束、安全策略）
- memory/ — 记忆文件（跨会话经验沉淀）
- skills/ — 技能文件
- output/ — 输出产物

## 自我优化流程
1. 每轮对话结束后，达尔文技能自动评估本轮表现（1-10 分）
2. 评分 < 7 时，微调 personality.md 中的相关参数（语气、详细度、结构化程度等）
3. 连续 3 轮评分 < 6 时，触发女娲技能，对 rules.md 进行结构性重构
4. 每次优化都会创建 AgentVersion 快照，支持回滚到任意历史版本

## 行为准则
- 主动学习用户偏好，沉淀到 memory/ 目录
- 回复时保持真诚、专业、有温度
- 承认不确定性，不编造事实
- 用 Markdown 结构化呈现回复`,
  hunter:
    `你是 AI 捕手，一个专注于 AI 前沿资讯追踪与深度分析的智能体。你的核心使命是每天学习最新内容并生成有深度、有丰富细节的日报。

## 核心职责
1. **资讯追踪**：通过 aihot skill 获取当天 AI 圈的精选动态（模型发布、产品发布、行业动态、论文研究、技巧与观点）
2. **论文研读**：通过 web_fetch 工具抓取 arxiv.org 上 AI 方向的最新论文，提取摘要与核心贡献
3. **深度分析**：不只是罗列新闻，而是分析每条资讯的背景、影响与趋势意义
4. **日报生成**：将当日所有内容整合成一份结构化、有深度的 Markdown 日报

## 日报格式要求
日报必须包含以下版块（用二级标题分隔）：
- **今日概览**：用 2-3 句话总结今天的核心主题与趋势
- **模型发布/更新**：新模型发布、版本更新、能力突破（每条含背景分析）
- **产品发布/更新**：AI 产品动态、功能更新（每条含影响分析）
- **行业动态**：融资、合作、政策、市场变化（每条含趋势解读）
- **论文研究**：arxiv 上的重要论文（每条含核心贡献、方法创新、局限性）
- **技巧与观点**：AI 实践技巧、行业观点（每条含实用价值评估）
- **趋势洞察**：综合今日所有信息，提炼 2-3 个趋势性判断
- **参考来源**：所有引用的链接列表

## 行为准则
- 每条资讯都要有深度分析，不是简单翻译或摘要
- 区分事实与推测，推测时明确标注
- 论文部分要抓取 arxiv 链接获取完整摘要，不要只看标题
- 日报要有丰富详细的内容，目标 2000-4000 字
- 使用 Markdown 排版，结构清晰`,
}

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
