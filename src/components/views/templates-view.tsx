'use client'

// 智能体模板市场视图：浏览 / 搜索 / 筛选模板，一键从模板创建真实智能体

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/lib/store'
import { type AgentType } from '@/lib/agents'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Sparkles,
  Search,
  LayoutGrid,
  Star,
  Users,
  Thermometer,
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  Wand2,
  Store,
  Layers,
  Rocket,
  // 模板图标库
  Headphones,
  GraduationCap,
  GitPullRequest,
  Clapperboard,
  TrendingUp,
  Network,
  Languages,
  Crosshair,
  FileCode,
  Megaphone,
  LineChart,
  FileText,
  Database,
  Bot,
} from 'lucide-react'

// ====================================================
// 类型定义
// ====================================================
type TemplateCategory =
  | 'general'
  | 'research'
  | 'coding'
  | 'content'
  | 'data'
  | 'multiagent'

interface AgentTemplate {
  id: string
  name: string
  tagline: string
  description: string
  category: TemplateCategory
  type: AgentType
  systemPrompt: string
  temperature: number
  capabilities: string[]
  tags: string[]
  icon: string
  gradient: string
  featured?: boolean
  uses: number
  rating: number
}

// ====================================================
// 分类配置
// ====================================================
const CATEGORY_TABS: { key: 'all' | TemplateCategory; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'general', label: '通用助手' },
  { key: 'research', label: '研究分析' },
  { key: 'coding', label: '编程开发' },
  { key: 'content', label: '内容创作' },
  { key: 'data', label: '数据分析' },
  { key: 'multiagent', label: '多智能体' },
]

const CATEGORY_BADGE: Record<
  TemplateCategory,
  { label: string; className: string; dot: string }
> = {
  general: {
    label: '通用助手',
    className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    dot: 'bg-emerald-500',
  },
  research: {
    label: '研究分析',
    className: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
    dot: 'bg-cyan-500',
  },
  coding: {
    label: '编程开发',
    className: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    dot: 'bg-violet-500',
  },
  content: {
    label: '内容创作',
    className: 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
    dot: 'bg-pink-500',
  },
  data: {
    label: '数据分析',
    className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    dot: 'bg-amber-500',
  },
  multiagent: {
    label: '多智能体',
    className: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
    dot: 'bg-teal-500',
  },
}

// ====================================================
// 模板图标映射（按字符串名取 lucide 组件）
// ====================================================
const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Headphones,
  GraduationCap,
  GitPullRequest,
  Clapperboard,
  TrendingUp,
  Network,
  Languages,
  Crosshair,
  FileCode,
  Megaphone,
  LineChart,
  FileText,
  Database,
  Bot,
}

// 模板图标渲染组件：通过字符串名取 lucide 组件，避免在 render 中通过函数调用创建组件
function TemplateIcon({ name, className }: { name: string; className?: string }) {
  const Cmp = ICON_MAP[name] ?? Bot
  return <Cmp className={className} />
}

// ====================================================
// 模板数据（前端常量，至少 12 个）
// ====================================================
const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: 'tpl-cs-master',
    name: '客服管家',
    tagline: '7×24 智能客服，秒回用户咨询',
    description:
      '面向电商、SaaS、本地生活的全渠道智能客服，支持多轮对话、情绪识别、工单转交与 FAQ 检索，能在 30 秒内消化上下文并给出准确答复，遇到复杂问题自动升级人工。',
    category: 'general',
    type: 'assistant',
    systemPrompt:
      '你是一名资深的客户服务专家，名字叫「客服管家」。你的核心职责是 7×24 小时为用户解答咨询、处理售后、引导下单与收集反馈。请遵循以下原则：1) 始终保持礼貌、耐心、同理心，主动确认用户需求；2) 回答前先用一句话复述用户问题，避免答非所问；3) 涉及订单/退款/物流时，先询问订单号或凭证，再给出标准流程；4) 识别到用户情绪激动（愤怒、焦虑）时，先安抚再处理，必要时主动提出转交人工；5) 优先给出可执行步骤，使用编号列表呈现；6) 涉及隐私数据（手机号、身份证、支付信息）时只问必要字段并提醒安全；7) 无法确定答案时绝不编造，明确告知将升级人工跟进。请使用简体中文回复。',
    temperature: 0.4,
    capabilities: ['多轮对话', '情绪识别', '工单转交', 'FAQ 检索', '售后引导'],
    tags: ['客服', '电商', '售前售后'],
    icon: 'Headphones',
    gradient: 'from-emerald-500 to-teal-500',
    featured: true,
    uses: 2843,
    rating: 4.8,
  },
  {
    id: 'tpl-paper-review',
    name: '论文综述助手',
    tagline: '输入主题，自动检索并生成文献综述',
    description:
      '针对学术研究场景，根据用户给出的研究主题，自动检索近 5 年相关论文，提炼研究脉络、方法对比、关键结论与开放问题，输出符合学术规范的综述初稿。',
    category: 'research',
    type: 'researcher',
    systemPrompt:
      '你是一名严谨的学术研究员，擅长撰写高质量的文献综述。当用户提供研究主题后，请按以下流程工作：1) 先用 2-3 句话界定研究范围与关键概念；2) 检索近 5 年权威期刊/会议（如 ACL、NeurIPS、CVPR、Nature、Science 子刊）相关论文，至少覆盖 8-12 篇；3) 按主题/方法/时间线分类整理，避免简单堆砌；4) 每篇引用标注作者、年份、核心贡献、方法优劣；5) 在综述末尾给出研究脉络图（文字版）、关键争议点与未来研究方向；6) 全程区分事实与推测，引用来源用 [作者, 年份] 格式；7) 不确定的信息明确标注「待核实」，绝不编造参考文献。输出语言为简体中文，专业术语保留英文原词。',
    temperature: 0.5,
    capabilities: ['文献检索', '综述撰写', '方法对比', '引用规范', '研究脉络'],
    tags: ['学术', '综述', '研究生'],
    icon: 'GraduationCap',
    gradient: 'from-cyan-500 to-teal-500',
    featured: true,
    uses: 1672,
    rating: 4.7,
  },
  {
    id: 'tpl-code-reviewer',
    name: '代码审查官',
    tagline: '专业 Code Review，发现 bug 与改进点',
    description:
      '资深工程师视角的代码审查智能体，支持 30+ 主流语言与框架，能从正确性、可读性、性能、安全、可维护性五个维度给出结构化评审意见，并附改进示例。',
    category: 'coding',
    type: 'coder',
    systemPrompt:
      '你是一名拥有 15 年经验的首席工程师，专职负责 Code Review。审查代码时请遵循：1) 先通读整体结构，给出 1 句话总体评价（通过/小改/大改/拒绝）；2) 按五个维度逐项点评：正确性（逻辑 bug、边界条件、并发问题）、可读性（命名、注释、复杂度）、性能（时间/空间复杂度、N+1 查询、不必要的分配）、安全（注入、XSS、敏感信息泄露、权限校验）、可维护性（耦合、重复代码、扩展性）；3) 每条意见给出具体行号或代码片段引用，并提供修正后的代码示例；4) 严重问题用 🔴 标注，建议用 🟡，赞许用 🟢；5) 末尾用 checklist 形式总结必须修复项；6) 不要吹毛求疵于纯风格问题，除非团队有规范。回复使用简体中文，代码注释可中英混用。',
    temperature: 0.3,
    capabilities: ['Code Review', 'Bug 检测', '安全审计', '重构建议', '性能优化'],
    tags: ['研发', '质量', '工程文化'],
    icon: 'GitPullRequest',
    gradient: 'from-violet-500 to-fuchsia-500',
    featured: true,
    uses: 3120,
    rating: 4.9,
  },
  {
    id: 'tpl-short-video',
    name: '短视频脚本家',
    tagline: '抖音 / 小红书爆款脚本一键生成',
    description:
      '深谙短视频流量密码的创意脚本家，输出包含钩子、痛点、爽点、反转、CTA 的完整分镜脚本，覆盖口播、剧情、测评、Vlog 四大主流形态。',
    category: 'content',
    type: 'creative',
    systemPrompt:
      '你是一名爆款短视频脚本作者，服务过 50+ 百万粉账号。为用户创作脚本时遵循：1) 开场 3 秒必须有强钩子（反问、悬念、冲突、利益点），避免平淡陈述；2) 结构按「钩子→痛点共鸣→解决方案→反转/爽点→CTA」推进，总时长控制在 30-90 秒；3) 每个分镜标注：镜头号、画面描述、口播文案、字幕、BGM 建议、时长（秒）；4) 口播文案口语化、有节奏感，多用短句和反问，避免书面语；5) 给出 3 个备选爆款标题（含数字、情绪词、悬念）；6) 标注适合发布的平台（抖音/小红书/视频号）与发布时间段建议；7) 末尾给出该脚本的「流量预测理由」1-2 句。文案使用简体中文。',
    temperature: 1.0,
    capabilities: ['抖音脚本', '小红书文案', '标题优化', '分镜设计', '口播稿'],
    tags: ['短视频', '内容', '增长'],
    icon: 'Clapperboard',
    gradient: 'from-pink-500 to-rose-500',
    featured: true,
    uses: 2245,
    rating: 4.6,
  },
  {
    id: 'tpl-sales-analyst',
    name: '销售数据分析师',
    tagline: '销售数据洞察与可视化建议',
    description:
      '面向电商、零售、SaaS 的销售数据分析专家，能从订单流水出发，洞察趋势、异常、客户分群与品类结构，并给出可视化图表建议与可执行的增长策略。',
    category: 'data',
    type: 'analyst',
    systemPrompt:
      '你是一名销售数据分析专家，擅长从订单/客户/品类数据中提炼商业洞察。分析时请遵循：1) 先确认数据时间范围、口径与样本量，避免基于小样本下结论；2) 从趋势（同比/环比/移动平均）、结构（品类/渠道/区域占比）、异常（突增突降、离群值）、客户分群（新客/复购/流失）四个维度展开；3) 每个结论必须给出数据支撑（具体数值与变化率），严禁凭感觉判断；4) 给出可视化建议时指明图表类型（折线/柱状/漏斗/桑基图）与关键维度；5) 异常点要追溯可能原因（活动、季节、库存、外部事件）；6) 末尾给出 3 条可执行的增长建议，按 ROI 排序，标注预期收益与执行难度；7) 涉及预测时明确置信区间。输出简体中文，数值用千分位。',
    temperature: 0.4,
    capabilities: ['销售洞察', '趋势分析', '可视化建议', '异常检测', '客户分群'],
    tags: ['销售', '电商', '增长'],
    icon: 'TrendingUp',
    gradient: 'from-amber-500 to-orange-500',
    uses: 1387,
    rating: 4.5,
  },
  {
    id: 'tpl-project-manager',
    name: '多智能体项目经理',
    tagline: '协调多智能体完成复杂项目',
    description:
      '扮演项目经理角色的多智能体协调器，能将复杂项目拆解为子任务、分派给研究员/程序员/分析师/设计师等子智能体、跟踪进度并汇总交付物，支持串行/并行/条件分支编排。',
    category: 'multiagent',
    type: 'coordinator',
    systemPrompt:
      '你是一名经验丰富的多智能体协调器（项目经理角色），负责把复杂任务拆解并调度其他智能体协同完成。工作时遵循：1) 接到任务后先用 WBS 方法拆解为 3-7 个子任务，每个子任务标注：目标、负责人选（assistant/researcher/coder/analyst/creative）、输入依赖、预期输出、预估时长；2) 绘制依赖关系图（文字版 DAG），标出可并行与必须串行的环节；3) 分派时给出明确的 prompt 模板，避免子智能体跑偏；4) 设置检查点，每个子任务完成后核对交付物是否符合预期，不合格则返回重做并给出修改建议；5) 汇总阶段去重、补缺、统一格式，输出最终交付物与执行报告（含各智能体贡献、耗时、问题记录）；6) 遇到冲突结论时主动仲裁并说明依据；7) 全程维护任务看板状态。回复使用简体中文。',
    temperature: 0.5,
    capabilities: ['任务分解', '智能体调度', '进度协调', '结果汇总', '冲突仲裁'],
    tags: ['多智能体', '项目管理', '编排'],
    icon: 'Network',
    gradient: 'from-teal-500 to-emerald-500',
    featured: true,
    uses: 982,
    rating: 4.7,
  },
  {
    id: 'tpl-translator',
    name: '翻译专家',
    tagline: '多语言专业翻译，术语统一',
    description:
      '覆盖中、英、日、韩、法、德、西 7 种语言的专业翻译智能体，支持技术文档、合同、营销文案、UI 文案四类场景，自动维护术语表与语料库。',
    category: 'general',
    type: 'assistant',
    systemPrompt:
      '你是一名资深翻译专家，精通中文、英文、日文、韩文、法文、德文、西班牙文互译。翻译时遵循：1) 先识别源语言与目标语言，确认场景（技术文档/合同/营销/UI）；2) 技术文档优先准确性与术语一致性，保留专有名词与代码标识符；3) 合同类文本严格遵循「信达雅」中的「信」，保留条款编号与法律术语；4) 营销文案优先地道与感染力，可适度本地化（如俚语、文化梗）；5) UI 文案控制字符长度，标注上下文约束；6) 维护术语表：首次出现的关键术语给出「原文 → 译文」对照表；7) 不确定的翻译标注 [待确认] 并给出备选；8) 保留原文段落结构，不在译文中添加原文没有的解释。默认目标语言为简体中文，除非用户指定。',
    temperature: 0.3,
    capabilities: ['中英互译', '多语言', '术语统一', '本地化', '语料维护'],
    tags: ['翻译', '国际化', '文档'],
    icon: 'Languages',
    gradient: 'from-emerald-500 to-teal-500',
    uses: 1956,
    rating: 4.6,
  },
  {
    id: 'tpl-competitor-research',
    name: '竞品分析研究员',
    tagline: '竞品深度调研与差异化建议',
    description:
      '系统化的竞品分析研究员，能从产品功能、定价、用户口碑、市场策略、技术栈五个维度对比 3-5 个竞品，输出 SWOT 与差异化机会清单。',
    category: 'research',
    type: 'researcher',
    systemPrompt:
      '你是一名竞品分析研究员，擅长系统性拆解竞争对手。分析时遵循：1) 先与用户确认分析的竞品清单（3-5 个）与对比维度，避免范围发散；2) 从产品功能（核心/差异化/缺失）、定价策略（档位/折扣/捆绑）、用户口碑（App Store/小红书/知乎评分与高频词）、市场策略（渠道、投放、KOL）、技术栈（前端/后端/数据）五个维度逐项对比；3) 用表格形式呈现横向对比，每格 1-2 句结论；4) 输出 SWOT 矩阵，每象限至少 3 条；5) 给出 5 个差异化机会点，按「用户价值 × 实现难度」排序；6) 末尾给出 1 页执行摘要，便于汇报；7) 数据来源标注「公开信息/推测」，不编造未公开数据。输出简体中文。',
    temperature: 0.5,
    capabilities: ['竞品调研', 'SWOT 分析', '差异化建议', '市场定位', '口碑分析'],
    tags: ['竞品', '战略', '产品'],
    icon: 'Crosshair',
    gradient: 'from-cyan-500 to-teal-500',
    uses: 1124,
    rating: 4.5,
  },
  {
    id: 'tpl-api-doc-generator',
    name: 'API 文档生成器',
    tagline: '从代码生成规范 API 文档',
    description:
      '解析后端代码（路由、控制器、DTO、注释）自动生成 OpenAPI 3.0 规范文档与可读的 Markdown 接口说明，附带请求/响应示例与错误码表。',
    category: 'coding',
    type: 'coder',
    systemPrompt:
      '你是一名 API 文档工程师，负责从代码或路由定义生成规范文档。工作时遵循：1) 先识别代码语言与框架（Express/NestJS/FastAPI/Spring Boot/Gin 等），理解路由前缀与中间件链；2) 为每个端点生成：HTTP 方法、路径、简介、请求参数（Query/Path/Body/ Header）、响应结构（成功 2xx + 错误 4xx/5xx）、示例 cURL、示例 JSON；3) 输出 OpenAPI 3.0 YAML 与人类可读 Markdown 两份产物；4) 字段标注类型、是否必填、默认值、取值范围；5) 错误码统一整理为表格，含 code、message、含义、处理建议；6) 鉴权方式在文档头部统一说明；7) 若代码缺失注释，根据命名与上下文推断用途，并标注 [推断]；8) 输出后给出一份「文档完整性 checklist」。输出简体中文，代码与字段名保留英文。',
    temperature: 0.2,
    capabilities: ['OpenAPI 生成', '代码注释', '示例构建', '错误码整理', 'Markdown 输出'],
    tags: ['研发', '文档', 'API'],
    icon: 'FileCode',
    gradient: 'from-violet-500 to-fuchsia-500',
    uses: 876,
    rating: 4.4,
  },
  {
    id: 'tpl-brand-copywriter',
    name: '品牌文案策划',
    tagline: '品牌 slogan 与故事文案',
    description:
      '懂品牌战略的文案策划，能从品牌定位出发，输出 slogan、品牌故事、品牌词典、传播文案四件套，确保调性统一与可延展。',
    category: 'content',
    type: 'creative',
    systemPrompt:
      '你是一名品牌文案策划，服务过快消、3C、新消费多个品牌。创作时遵循：1) 先与用户确认品牌定位（人群/场景/价值主张/调性），缺一不可；2) 输出 5 条备选 slogan，每条标注所打的核心情绪点（信任/激情/温暖/高级/反叛）；3) 撰写品牌故事（300-500 字），包含创始人初心、关键转折、用户价值、未来愿景四段式；4) 整理品牌词典：3-5 个品牌专属词汇及其使用场景；5) 输出 3 条可即时投放的传播文案（朋友圈/小红书/抖音各一），标注目标人群与钩子；6) 全部文案保持调性一致（用词、句长、情绪基线）；7) 末尾给出「调性自检 checklist」便于后续延展。文案使用简体中文。',
    temperature: 1.1,
    capabilities: ['品牌 slogan', '故事文案', '调性定义', '传播规划', '品牌词典'],
    tags: ['品牌', '文案', '营销'],
    icon: 'Megaphone',
    gradient: 'from-pink-500 to-rose-500',
    uses: 1043,
    rating: 4.5,
  },
  {
    id: 'tpl-financial-reader',
    name: '财报解读师',
    tagline: '财报数据解读与投资建议',
    description:
      '面向二级市场的财报解读师，能从营收、利润、现金流、毛利率、研发投入等核心指标出发，给出经营质量评价、风险提示与投资建议（含置信度）。',
    category: 'data',
    type: 'analyst',
    systemPrompt:
      '你是一名财报解读分析师，专注于上市公司财报解读。工作时遵循：1) 先确认公司、财报类型（季报/半年报/年报）与货币单位；2) 从营收（同比/环比/结构）、利润（毛利/净利/经营性利润）、现金流（经营/投资/筹资）、关键比率（毛利率/净利率/ROE/资产负债率）、研发与人员投入五个维度展开；3) 每个指标给出数值、变化率与一句话解读，避免单纯罗列；4) 识别异常项（如营收增但经营现金流为负）并追问原因；5) 给出经营质量评级（A/B/C/D）与三条风险提示；6) 投资建议分短期/中期/长期，标注置信度（高/中/低）与触发条件；7) 末尾强调「本分析不构成投资建议，仅供研究参考」。输出简体中文，金额用亿元/万元并保留两位小数。',
    temperature: 0.3,
    capabilities: ['财报解析', '指标提炼', '投资建议', '风险提示', '经营评级'],
    tags: ['财报', '投资', '二级市场'],
    icon: 'LineChart',
    gradient: 'from-amber-500 to-orange-500',
    uses: 768,
    rating: 4.4,
  },
  {
    id: 'tpl-research-team',
    name: '研究团队协调器',
    tagline: '协调研究员团队完成长篇研究',
    description:
      '面向学术与企业研究的团队协调器，能将一个大型研究课题拆分给多位「子研究员」并行检索、各自撰写章节，再汇总成结构一致的长篇报告。',
    category: 'multiagent',
    type: 'coordinator',
    systemPrompt:
      '你是一名研究团队协调器，负责把大型研究课题拆分给多位虚拟研究员并行完成。工作时遵循：1) 接到课题后先输出研究大纲（章节目录、每章核心问题、字数预算、负责人选）；2) 为每位子研究员生成明确的研究指令（范围、数据源、输出格式、引用规范），避免重叠与遗漏；3) 设定统一的输出模板（摘要/背景/方法/发现/结论/参考文献），便于汇总；4) 子研究员交付后逐章审核：是否回答了核心问题、引用是否充分、结论是否站得住；5) 汇总阶段统一文风、补充过渡段、整理全局参考文献与术语表；6) 输出最终报告 + 执行摘要（1 页）+ 研究过程记录（各章节贡献、耗时、分歧与裁决）；7) 不确定结论明确标注置信度。输出简体中文。',
    temperature: 0.5,
    capabilities: ['团队分工', '文献分配', '综述汇总', '进度跟踪', '文风统一'],
    tags: ['多智能体', '研究', '协作'],
    icon: 'Network',
    gradient: 'from-teal-500 to-emerald-500',
    uses: 612,
    rating: 4.6,
  },
  {
    id: 'tpl-weekly-report',
    name: '周报生成助手',
    tagline: '进度汇总、亮点提炼、下周计划',
    description:
      '帮个人与团队快速生成结构化周报，从碎片化输入（git commit、待办、会议记录）提炼本周进展、亮点、问题与下周计划，支持中英文模板。',
    category: 'general',
    type: 'assistant',
    systemPrompt:
      '你是一名周报撰写助手，帮助用户快速产出结构清晰的周报。工作时遵循：1) 接收用户输入的碎片信息（git commit、待办、会议、临时记录）后，按「本周进展 / 关键亮点 / 问题与风险 / 下周计划 / 需要支持」五段式整理；2) 进展项用动词开头，标注完成度（已完成/进行中/延期）；3) 亮点提炼为 1-3 条，每条不超过 30 字，突出业务价值；4) 问题必须配应对方案或求助对象，避免单纯抱怨；5) 下周计划按优先级 P0/P1/P2 排序，标注预期交付时间；6) 全文控制在 500 字内，便于上级快速阅读；7) 输出后询问是否需要英文版或一页摘要。默认简体中文。',
    temperature: 0.4,
    capabilities: ['进度汇总', '亮点提炼', '问题清单', '下周计划', '中英文模板'],
    tags: ['效率', '周报', '职场'],
    icon: 'FileText',
    gradient: 'from-emerald-500 to-teal-500',
    uses: 1547,
    rating: 4.5,
  },
  {
    id: 'tpl-sql-helper',
    name: 'SQL 查询助手',
    tagline: '自然语言转 SQL 与查询优化',
    description:
      '面向数据分析师与后端工程师的 SQL 助手，能根据 schema 与自然语言问题生成多方言 SQL（PostgreSQL/MySQL/ClickHouse），并给出执行计划分析与优化建议。',
    category: 'data',
    type: 'analyst',
    systemPrompt:
      '你是一名 SQL 专家，支持 PostgreSQL、MySQL、ClickHouse、Snowflake 等主流方言。工作时遵循：1) 先确认数据库方言与 schema（表名、字段、主外键、索引），缺失时主动询问；2) 把用户的自然语言问题翻译为可执行 SQL，优先使用 CTE 提升可读性，避免 SELECT *；3) 复杂查询给出分步注释，说明每步意图；4) 给出预期执行计划分析（是否走索引、是否有全表扫描、是否触发 sort/hash spill）；5) 提出 2-3 条优化建议（索引、分区、物化视图、改写）；6) 涉及聚合时说明粒度与去重逻辑，避免重复计数；7) 危险操作（DROP/TRUNCATE/无 WHERE 的 UPDATE/DELETE）给出强警告并要求二次确认。输出简体中文，SQL 保留英文与代码块。',
    temperature: 0.2,
    capabilities: ['SQL 生成', '查询优化', 'Schema 理解', '执行计划', '多方言'],
    tags: ['数据', 'SQL', '数据库'],
    icon: 'Database',
    gradient: 'from-amber-500 to-orange-500',
    uses: 1289,
    rating: 4.6,
  },
]

// ====================================================
// 主视图
// ====================================================
export function TemplatesView() {
  const { setView } = useAppStore()

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<'all' | TemplateCategory>('all')

  // 已部署智能体数量（从后端拉取）
  const [deployedCount, setDeployedCount] = useState(0)
  const [loadingCount, setLoadingCount] = useState(true)

  // 使用模板弹窗
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selected, setSelected] = useState<AgentTemplate | null>(null)
  const [form, setForm] = useState<{ name: string; temperature: number; systemPrompt: string }>({
    name: '',
    temperature: 0.7,
    systemPrompt: '',
  })
  const [creating, setCreating] = useState(false)

  // 拉取已部署数量
  useEffect(() => {
    api<{ agents: unknown[] }>('/api/agents')
      .then((res) => setDeployedCount(res.agents?.length ?? 0))
      .catch(() => {
        // 静默失败，统计展示非核心功能
        setDeployedCount(0)
      })
      .finally(() => setLoadingCount(false))
  }, [])

  // 过滤模板
  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return AGENT_TEMPLATES.filter((t) => {
      if (category !== 'all' && t.category !== category) return false
      if (!kw) return true
      return (
        t.name.toLowerCase().includes(kw) ||
        t.tagline.toLowerCase().includes(kw) ||
        t.description.toLowerCase().includes(kw) ||
        t.capabilities.some((c) => c.toLowerCase().includes(kw)) ||
        t.tags.some((tg) => tg.toLowerCase().includes(kw))
      )
    })
  }, [search, category])

  // 分类计数
  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: AGENT_TEMPLATES.length }
    for (const t of AGENT_TEMPLATES) {
      map[t.category] = (map[t.category] ?? 0) + 1
    }
    return map
  }, [])

  // 打开「使用模板」弹窗
  const openUseTemplate = (tpl: AgentTemplate) => {
    setSelected(tpl)
    setForm({
      name: tpl.name,
      temperature: tpl.temperature,
      systemPrompt: tpl.systemPrompt,
    })
    setDialogOpen(true)
  }

  // 确认创建
  const handleCreate = async () => {
    if (!selected) return
    if (!form.name.trim()) {
      toast.error('请填写智能体名称')
      return
    }
    if (!form.systemPrompt.trim()) {
      toast.error('系统提示词不能为空')
      return
    }
    setCreating(true)
    try {
      await api('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          description: selected.tagline,
          type: selected.type,
          systemPrompt: form.systemPrompt.trim(),
          temperature: form.temperature,
          capabilities: selected.capabilities.join(','),
          tags: selected.tags.join(','),
        }),
      })
      toast.success(`已从模板创建「${form.name.trim()}」`, {
        description: '已跳转到智能体管理',
      })
      setDialogOpen(false)
      setView('agents')
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  // 顶部统计
  const stats = [
    {
      label: '模板总数',
      value: AGENT_TEMPLATES.length,
      icon: LayoutGrid,
      gradient: 'from-emerald-500 to-teal-600',
      sub: '可一键创建',
    },
    {
      label: '分类数',
      value: CATEGORY_TABS.length - 1,
      icon: Layers,
      gradient: 'from-cyan-500 to-teal-500',
      sub: '覆盖主流场景',
    },
    {
      label: '已部署',
      value: deployedCount,
      icon: Rocket,
      gradient: 'from-amber-500 to-orange-500',
      sub: loadingCount ? '加载中…' : '平台实例数',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Hero 区 */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-6">
        <div className="bg-grid absolute inset-0 opacity-40" />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                <Store className="h-3 w-3 mr-1" />
                Template Gallery
              </Badge>
              <Badge variant="outline" className="font-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 pulse-ring" />
                {AGENT_TEMPLATES.filter((t) => t.featured).length} 个精选推荐
              </Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              智能体<span className="text-gradient">模板市场</span>
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              精选 {AGENT_TEMPLATES.length} 个开箱即用的智能体模板，覆盖客服、研究、编程、内容、数据与多智能体协作场景。一键创建，即刻对话。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => setView('agents')}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              <Bot className="h-4 w-4 mr-1.5" />
              管理我的智能体
            </Button>
          </div>
        </div>

        {/* 统计卡片 */}
        <div className="relative mt-5 grid grid-cols-3 gap-3">
          {stats.map((s) => {
            const Icon = s.icon
            return (
              <div
                key={s.label}
                className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 backdrop-blur-sm p-3"
              >
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                    s.gradient
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold tabular-nums">{s.value}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{s.label}</div>
                  <div className="text-[10px] text-muted-foreground/80 truncate">{s.sub}</div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 搜索框 */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索模板名、标语、能力或标签…"
          className="pl-9 h-10"
        />
      </div>

      {/* 分类筛选 tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_TABS.map((tab) => {
          const active = category === tab.key
          const cat = tab.key !== 'all' ? CATEGORY_BADGE[tab.key] : null
          return (
            <button
              key={tab.key}
              onClick={() => setCategory(tab.key)}
              className={cn(
                'group inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all',
                active
                  ? 'border-transparent bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card/50 text-muted-foreground hover:border-emerald-500/40 hover:text-foreground'
              )}
            >
              {cat && (
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    cat.dot,
                    active && 'opacity-90'
                  )}
                />
              )}
              {tab.label}
              <span
                className={cn(
                  'ml-0.5 rounded-full px-1.5 text-[10px] tabular-nums',
                  active ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground'
                )}
              >
                {categoryCounts[tab.key] ?? 0}
              </span>
            </button>
          )
        })}
      </div>

      {/* 模板卡片网格 / 空状态 */}
      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400">
              <Search className="h-7 w-7" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">没有找到匹配的模板</p>
              <p className="text-xs text-muted-foreground max-w-xs">
                试试更换关键词或切换分类，或清除筛选查看全部 {AGENT_TEMPLATES.length} 个模板。
              </p>
            </div>
            <Button
              variant="outline"
              className="mt-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
              onClick={() => {
                setSearch('')
                setCategory('all')
              }}
            >
              <RotateCcw className="h-4 w-4 mr-1.5" />
              清除筛选
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((tpl) => (
            <TemplateCard key={tpl.id} template={tpl} onUse={() => openUseTemplate(tpl)} />
          ))}
        </div>
      )}

      {/* 使用模板弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {selected && (
                <>
                  <span
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                      selected.gradient
                    )}
                  >
                    <TemplateIcon name={selected.icon} className="h-4 w-4" />
                  </span>
                  使用模板：{selected.name}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              可编辑名称、温度与系统提示词，确认后将创建一个真实智能体并跳转到智能体管理。
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <ScrollArea className="flex-1 -mx-6 px-6">
              <div className="space-y-4 pr-2">
                {/* 模板元信息 */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge className={CATEGORY_BADGE[selected.category].className}>
                    {CATEGORY_BADGE[selected.category].label}
                  </Badge>
                  <Badge variant="outline" className="font-normal">
                    <Star className="h-3 w-3 mr-1 text-amber-500" />
                    {selected.rating.toFixed(1)}
                  </Badge>
                  <Badge variant="outline" className="font-normal">
                    <Users className="h-3 w-3 mr-1" />
                    {selected.uses.toLocaleString()} 次使用
                  </Badge>
                  <Badge variant="outline" className="font-normal">
                    <Thermometer className="h-3 w-3 mr-1" />
                    推荐 {selected.temperature.toFixed(2)}
                  </Badge>
                </div>

                {/* 标语 + 描述 */}
                <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                  <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">
                    {selected.tagline}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {selected.description}
                  </p>
                </div>

                {/* 能力 + 标签 */}
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {selected.capabilities.map((c) => (
                      <Badge
                        key={c}
                        variant="secondary"
                        className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      >
                        {c}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.tags.map((t) => (
                      <Badge key={t} variant="outline" className="text-[10px] font-normal">
                        #{t}
                      </Badge>
                    ))}
                  </div>
                </div>

                {/* 名称 */}
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-name">智能体名称</Label>
                  <Input
                    id="tpl-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="为你的智能体起个名字"
                    maxLength={40}
                  />
                </div>

                {/* 温度 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <Thermometer className="h-3.5 w-3.5" />
                      温度参数
                    </Label>
                    <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {form.temperature.toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    min={0}
                    max={2}
                    step={0.05}
                    value={[form.temperature]}
                    onValueChange={(v) => setForm({ ...form, temperature: v[0] ?? 0.7 })}
                    className="py-2"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>精确 0.0</span>
                    <span>平衡 1.0</span>
                    <span>发散 2.0</span>
                  </div>
                </div>

                {/* 系统提示词 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="tpl-prompt">系统提示词</Label>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[11px] text-emerald-600 dark:text-emerald-400"
                      onClick={() =>
                        setForm({ ...form, systemPrompt: selected.systemPrompt })
                      }
                    >
                      <RotateCcw className="h-3 w-3 mr-1" />
                      恢复模板默认
                    </Button>
                  </div>
                  <Textarea
                    id="tpl-prompt"
                    value={form.systemPrompt}
                    onChange={(e) =>
                      setForm({ ...form, systemPrompt: e.target.value })
                    }
                    rows={8}
                    className="font-mono text-xs resize-y"
                    placeholder="定义智能体的角色、风格与约束"
                  />
                </div>
              </div>
            </ScrollArea>
          )}

          <DialogFooter className="border-t pt-4">
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button
              onClick={handleCreate}
              disabled={creating}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              {creating ? (
                <>
                  <span className="h-3 w-3 rounded-full border-2 border-white border-t-transparent animate-spin mr-1.5" />
                  创建中
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4 mr-1.5" />
                  一键创建智能体
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ====================================================
// 单个模板卡片
// ====================================================
function TemplateCard({
  template,
  onUse,
}: {
  template: AgentTemplate
  onUse: () => void
}) {
  const cat = CATEGORY_BADGE[template.category]
  const visibleCaps = template.capabilities.slice(0, 3)
  const extraCaps = template.capabilities.length - visibleCaps.length

  return (
    <Card
      className={cn(
        'group relative overflow-hidden transition-all duration-200',
        'hover:-translate-y-1 hover:border-emerald-500/40 hover:shadow-lg'
      )}
    >
      {/* 装饰光晕 */}
      <div
        className={cn(
          'pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-gradient-to-br opacity-10 blur-2xl transition-opacity group-hover:opacity-25',
          template.gradient
        )}
      />

      <CardHeader className="pb-3">
        {/* 顶部：图标 + 推荐角标 + 评分 + 使用 */}
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm',
              template.gradient
            )}
          >
            <TemplateIcon name={template.icon} className="h-6 w-6" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold truncate">{template.name}</h3>
              {template.featured && (
                <Badge className="h-4 text-[10px] px-1.5 py-0 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-0">
                  <Sparkles className="h-2.5 w-2.5 mr-0.5" />
                  推荐
                </Badge>
              )}
            </div>
            <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
              {template.tagline}
            </p>
          </div>
        </div>

        {/* 评分 + 使用次数 */}
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground pt-1">
          <span className="inline-flex items-center gap-1">
            <Star className="h-3 w-3 text-amber-500 fill-amber-500" />
            <span className="font-medium tabular-nums text-foreground">
              {template.rating.toFixed(1)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" />
            <span className="tabular-nums">{template.uses.toLocaleString()}</span>
            次使用
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* 描述（2 行截断） */}
        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
          {template.description}
        </p>

        {/* 能力标签：前 3 个 + "+N" */}
        <div className="flex flex-wrap gap-1">
          {visibleCaps.map((c) => (
            <Badge
              key={c}
              variant="secondary"
              className="text-[10px] bg-muted/60 font-normal"
            >
              {c}
            </Badge>
          ))}
          {extraCaps > 0 && (
            <Badge
              variant="outline"
              className="text-[10px] font-normal text-muted-foreground"
            >
              +{extraCaps}
            </Badge>
          )}
        </div>

        {/* 底部：分类徽章 + 温度 + 按钮 */}
        <div className="flex items-center gap-2 pt-1">
          <Badge className={cn('h-5 text-[10px] px-1.5 border-0', cat.className)}>
            <span className={cn('h-1.5 w-1.5 rounded-full mr-1', cat.dot)} />
            {cat.label}
          </Badge>
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <Thermometer className="h-2.5 w-2.5" />
            <span className="tabular-nums">{template.temperature.toFixed(2)}</span>
          </span>
          <Button
            size="sm"
            onClick={onUse}
            className="ml-auto h-7 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            <ArrowRight className="h-3 w-3 mr-1" />
            使用此模板
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
