// ====================================================
// 配置向导（Onboarding Wizard）核心逻辑
// 借鉴 SCALE OS 的 7 步配置器设计，引导用户完成 T-agent 的初始化配置
// 7 步流程：系统选择 → Agent 选择 → 痛点诊断 → 架构预设 → 技能选择 → 偏好设置 → 生成配置
// ====================================================

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** 配置向导步骤标识 */
export type WizardStep =
  | 'system'
  | 'agent'
  | 'diagnosis'
  | 'architecture'
  | 'skills'
  | 'preferences'
  | 'generate'

/** 操作系统类型 */
export type WizardOS = 'macos' | 'linux' | 'windows'

/** 支持的 Agent 类型 */
export type WizardAgent =
  | 'claude-code'
  | 'cursor'
  | 'trae'
  | 'codex-cli'
  | 'gemini-cli'
  | 'opencode'
  | 'hermes'
  | 'custom'

/** 配置向导状态 */
export interface WizardState {
  /** 当前步骤 */
  currentStep: WizardStep
  /** 已完成的步骤 */
  completedSteps: WizardStep[]
  // 步骤1: 系统选择
  os: WizardOS
  // 步骤2: Agent 选择
  agent: WizardAgent
  // 步骤3: 痛点诊断
  painPoints: PainPoint[]
  // 步骤4: 架构预设
  architecture: ArchitecturePreset
  // 步骤5: 技能选择
  selectedSkills: string[]
  // 步骤6: 偏好设置
  preferences: WizardPreferences
  // 步骤7: 生成
  generatedConfig: GeneratedConfig | null
}

/** 痛点描述 */
export interface PainPoint {
  id: string
  label: string
  description: string
  selected: boolean
}

/** 架构预设 */
export interface ArchitecturePreset {
  framework: 'nextjs' | 'react' | 'vue' | 'nodejs' | 'python' | 'custom'
  database: 'sqlite' | 'postgresql' | 'mysql' | 'mongodb' | 'none'
  language: 'typescript' | 'javascript' | 'python' | 'java' | 'go'
  styling: 'tailwind' | 'css-modules' | 'styled-components' | 'none'
}

/** 偏好设置 */
export interface WizardPreferences {
  /** 测试驱动开发 */
  tdd: boolean
  /** 启用 Hook 拦截 */
  hooks: boolean
  /** 严格模式 */
  strictMode: boolean
  /** 自动修复 */
  autoFix: boolean
  /** 知识文档 */
  knowledgeDocs: boolean
  /** 多租户 */
  multiTenant: boolean
  /** 流式输出 */
  streaming: boolean
  /** 速率限制 */
  rateLimit: boolean
}

/** 生成的配置产物 */
export interface GeneratedConfig {
  /** AGENTS.md 内容 */
  agentConfig: string
  /** CLAUDE.md 内容 */
  claudeConfig: string
  /** hooks 配置 */
  hooksConfig: object
  /** 选中的技能列表 */
  skillsList: string[]
  /** 安装脚本 */
  installScript: string
  /** README 片段 */
  readme: string
}

/** 步骤校验结果 */
export interface StepValidation {
  valid: boolean
  errors: string[]
}

// ----------------------------------------------------
// 步骤顺序定义
// ----------------------------------------------------

/** 7 步顺序 */
export const WIZARD_STEPS: WizardStep[] = [
  'system',
  'agent',
  'diagnosis',
  'architecture',
  'skills',
  'preferences',
  'generate',
]

/** 步骤中文标签 */
export const STEP_LABELS: Record<WizardStep, string> = {
  system: '系统选择',
  agent: 'Agent 选择',
  diagnosis: '痛点诊断',
  architecture: '架构预设',
  skills: '技能选择',
  preferences: '偏好设置',
  generate: '生成配置',
}

// ----------------------------------------------------
// 可选项定义
// ----------------------------------------------------

/** 操作系统选项 */
export const OS_OPTIONS: { value: WizardOS; label: string; icon: string }[] = [
  { value: 'macos', label: 'macOS', icon: '' },
  { value: 'linux', label: 'Linux', icon: '' },
  { value: 'windows', label: 'Windows', icon: '' },
]

/** Agent 选项 */
export const AGENT_OPTIONS: {
  value: WizardAgent
  label: string
  description: string
}[] = [
  { value: 'claude-code', label: 'Claude Code', description: 'Anthropic 官方 CLI 编码助手' },
  { value: 'cursor', label: 'Cursor', description: 'AI 优先的代码编辑器' },
  { value: 'trae', label: 'Trae', description: '字节跳动 AI IDE' },
  { value: 'codex-cli', label: 'Codex CLI', description: 'OpenAI 命令行编码助手' },
  { value: 'gemini-cli', label: 'Gemini CLI', description: 'Google Gemini 命令行工具' },
  { value: 'opencode', label: 'OpenCode', description: '开源 AI 编码助手' },
  { value: 'hermes', label: 'Hermes', description: 'T-agent 内置 Hermes 运行时' },
  { value: 'custom', label: '自定义', description: '自定义 Agent 接入' },
]

/** 架构框架选项 */
export const FRAMEWORK_OPTIONS: ArchitecturePreset['framework'][] = [
  'nextjs',
  'react',
  'vue',
  'nodejs',
  'python',
  'custom',
]

/** 数据库选项 */
export const DATABASE_OPTIONS: ArchitecturePreset['database'][] = [
  'sqlite',
  'postgresql',
  'mysql',
  'mongodb',
  'none',
]

/** 语言选项 */
export const LANGUAGE_OPTIONS: ArchitecturePreset['language'][] = [
  'typescript',
  'javascript',
  'python',
  'java',
  'go',
]

/** 样式方案选项 */
export const STYLING_OPTIONS: ArchitecturePreset['styling'][] = [
  'tailwind',
  'css-modules',
  'styled-components',
  'none',
]

/** 可选技能清单（与内置技能对齐） */
export const AVAILABLE_SKILLS: { id: string; name: string; description: string }[] = [
  { id: 'deep-research', name: '深度研究', description: '多步骤、多来源信息检索与综合分析' },
  { id: 'code-review', name: '代码审查', description: '系统化审查代码质量、安全性与可维护性' },
  { id: 'creative-writing', name: '创意写作', description: '富有想象力与感染力的文案、故事、诗歌创作' },
  { id: 'task-planning', name: '任务规划', description: '拆解复杂任务、制定执行计划与风险预案' },
]

// ----------------------------------------------------
// 状态工厂
// ----------------------------------------------------

/**
 * 创建向导初始状态
 * 所有字段使用合理默认值，便于用户在此基础上修改
 */
export function createInitialState(): WizardState {
  return {
    currentStep: 'system',
    completedSteps: [],
    os: 'macos',
    agent: 'claude-code',
    painPoints: getPainPoints(),
    architecture: {
      framework: 'nextjs',
      database: 'sqlite',
      language: 'typescript',
      styling: 'tailwind',
    },
    selectedSkills: ['deep-research', 'code-review'],
    preferences: {
      tdd: false,
      hooks: true,
      strictMode: true,
      autoFix: true,
      knowledgeDocs: true,
      multiTenant: false,
      streaming: true,
      rateLimit: true,
    },
    generatedConfig: null,
  }
}

// ----------------------------------------------------
// 预定义数据
// ----------------------------------------------------

/**
 * 返回 8 个预定义痛点
 * 涵盖 AI 编码助手常见的失效模式
 */
export function getPainPoints(): PainPoint[] {
  return [
    {
      id: 'ai-lazy',
      label: 'AI 偷懒',
      description: 'AI 走捷径、省略步骤、给出敷衍的简化实现，未真正完成任务',
      selected: false,
    },
    {
      id: 'brute-retry',
      label: '暴力重试',
      description: '出错后无脑重试相同方案，不分析根因，浪费 Token 与时间',
      selected: false,
    },
    {
      id: 'hallucination',
      label: '幻觉',
      description: '编造不存在的 API、库、配置项或文件路径，导致运行失败',
      selected: false,
    },
    {
      id: 'overreach',
      label: '越权',
      description: '超出授权范围执行危险操作（删除文件、修改配置、调用生产接口）',
      selected: false,
    },
    {
      id: 'context-loss',
      label: '上下文丢失',
      description: '长对话中遗忘早期约定、需求或代码风格，导致前后不一致',
      selected: false,
    },
    {
      id: 'scope-creep',
      label: '范围蔓延',
      description: '主动扩展任务范围，修改未要求的文件，引入不必要的"改进"',
      selected: false,
    },
    {
      id: 'premature-end',
      label: '过早终止',
      description: '未完成验证就声称完成，遗漏边界条件、测试或文档',
      selected: false,
    },
    {
      id: 'token-waste',
      label: 'Token 浪费',
      description: '冗长输出、重复读取文件、不必要的探索，消耗过多 Token',
      selected: false,
    },
  ]
}

/**
 * 返回架构预设选项
 * 提供几套常见组合供用户快速选择
 */
export function getArchitecturePresets(): {
  id: string
  label: string
  description: string
  preset: ArchitecturePreset
}[] {
  return [
    {
      id: 'next-fullstack',
      label: 'Next.js 全栈',
      description: 'Next.js + TypeScript + Tailwind + SQLite，适合快速原型与中小型应用',
      preset: {
        framework: 'nextjs',
        database: 'sqlite',
        language: 'typescript',
        styling: 'tailwind',
      },
    },
    {
      id: 'react-spa',
      label: 'React SPA',
      description: 'React + JavaScript + CSS Modules + PostgreSQL，适合前端单页应用',
      preset: {
        framework: 'react',
        database: 'postgresql',
        language: 'javascript',
        styling: 'css-modules',
      },
    },
    {
      id: 'vue-modern',
      label: 'Vue 现代',
      description: 'Vue + TypeScript + Tailwind + MySQL，适合 Vue 生态项目',
      preset: {
        framework: 'vue',
        database: 'mysql',
        language: 'typescript',
        styling: 'tailwind',
      },
    },
    {
      id: 'node-api',
      label: 'Node.js API',
      description: 'Node.js + TypeScript + MongoDB，适合纯后端 API 服务',
      preset: {
        framework: 'nodejs',
        database: 'mongodb',
        language: 'typescript',
        styling: 'none',
      },
    },
    {
      id: 'python-data',
      label: 'Python 数据',
      description: 'Python + PostgreSQL，适合数据分析与机器学习项目',
      preset: {
        framework: 'python',
        database: 'postgresql',
        language: 'python',
        styling: 'none',
      },
    },
  ]
}

// ----------------------------------------------------
// 痛点诊断
// ----------------------------------------------------

/**
 * 根据痛点推荐配置
 * 返回针对所选痛点的偏好与技能建议
 */
export function diagnosePainPoints(pains: PainPoint[]): {
  recommendedPreferences: Partial<WizardPreferences>
  recommendedSkills: string[]
  notes: string[]
} {
  const selected = pains.filter((p) => p.selected)
  const recommendedPreferences: Partial<WizardPreferences> = {}
  const recommendedSkills = new Set<string>()
  const notes: string[] = []

  for (const pain of selected) {
    switch (pain.id) {
      case 'ai-lazy':
        recommendedPreferences.strictMode = true
        recommendedPreferences.autoFix = false
        notes.push('AI 偷懒：启用严格模式，禁用自动修复，强制完整执行')
        break
      case 'brute-retry':
        recommendedPreferences.hooks = true
        recommendedSkills.add('task-planning')
        notes.push('暴力重试：启用 Hook 拦截，引入任务规划技能，强制先分析根因')
        break
      case 'hallucination':
        recommendedPreferences.strictMode = true
        recommendedPreferences.knowledgeDocs = true
        recommendedSkills.add('code-review')
        notes.push('幻觉：启用严格模式与知识文档，引入代码审查交叉验证')
        break
      case 'overreach':
        recommendedPreferences.hooks = true
        recommendedPreferences.strictMode = true
        notes.push('越权：启用 Hook 拦截与严格模式，限制危险操作')
        break
      case 'context-loss':
        recommendedPreferences.knowledgeDocs = true
        recommendedSkills.add('task-planning')
        notes.push('上下文丢失：启用知识文档持久化约定，引入任务规划跟踪进度')
        break
      case 'scope-creep':
        recommendedPreferences.strictMode = true
        recommendedSkills.add('task-planning')
        notes.push('范围蔓延：启用严格模式，引入任务规划明确边界')
        break
      case 'premature-end':
        recommendedPreferences.tdd = true
        recommendedSkills.add('code-review')
        notes.push('过早终止：启用 TDD，引入代码审查确认完成度')
        break
      case 'token-waste':
        recommendedPreferences.streaming = true
        recommendedPreferences.rateLimit = true
        notes.push('Token 浪费：启用流式输出与速率限制，控制消耗')
        break
    }
  }

  return {
    recommendedPreferences,
    recommendedSkills: Array.from(recommendedSkills),
    notes,
  }
}

// ----------------------------------------------------
// 步骤进度与校验
// ----------------------------------------------------

/**
 * 返回步骤完成度百分比（0-100）
 * 基于当前状态评估各步骤的填写完整度
 */
export function getStepProgress(step: WizardStep, state: WizardState): number {
  switch (step) {
    case 'system':
      return state.os ? 100 : 0
    case 'agent':
      return state.agent ? 100 : 0
    case 'diagnosis':
      // 至少选择 1 个痛点视为 100%，否则按比例
      const selectedCount = state.painPoints.filter((p) => p.selected).length
      return selectedCount > 0 ? 100 : 0
    case 'architecture':
      return state.architecture.framework ? 100 : 0
    case 'skills':
      return state.selectedSkills.length > 0 ? 100 : 0
    case 'preferences':
      return 100 // 偏好均有默认值，始终视为完成
    case 'generate':
      return state.generatedConfig ? 100 : 0
    default:
      return 0
  }
}

/**
 * 校验指定步骤的状态是否合法
 * 返回校验结果与错误信息列表
 */
export function validateStep(step: WizardStep, state: WizardState): StepValidation {
  const errors: string[] = []

  switch (step) {
    case 'system':
      if (!state.os) errors.push('请选择操作系统')
      break
    case 'agent':
      if (!state.agent) errors.push('请选择 Agent 类型')
      break
    case 'diagnosis':
      // 痛点可不选，但建议至少选 1 个
      // 此处不强制，仅当 painPoints 字段缺失时报错
      if (!Array.isArray(state.painPoints)) errors.push('痛点列表缺失')
      break
    case 'architecture':
      if (!state.architecture?.framework) errors.push('请选择框架')
      if (!state.architecture?.language) errors.push('请选择语言')
      break
    case 'skills':
      if (!Array.isArray(state.selectedSkills)) errors.push('技能列表缺失')
      break
    case 'preferences':
      if (!state.preferences) errors.push('偏好设置缺失')
      break
    case 'generate':
      // 生成步骤无需前置校验，进入即可
      break
  }

  return { valid: errors.length === 0, errors }
}

// ----------------------------------------------------
// 配置生成
// ----------------------------------------------------

/**
 * 根据向导状态生成完整配置
 * 汇总 AGENTS.md、CLAUDE.md、hooks、技能、安装脚本、README
 */
export function generateConfig(state: WizardState): GeneratedConfig {
  return {
    agentConfig: generateAgentsMd(state),
    claudeConfig: generateClaudeMd(state),
    hooksConfig: generateHooksConfig(state),
    skillsList: state.selectedSkills,
    installScript: generateInstallScript(state),
    readme: generateReadme(state),
  }
}

/**
 * 生成 AGENTS.md 内容
 * 描述项目背景、Agent 约定、痛点防护策略
 */
export function generateAgentsMd(state: WizardState): string {
  const selectedPains = state.painPoints.filter((p) => p.selected)
  const painsSection =
    selectedPains.length > 0
      ? selectedPains
          .map((p) => `- **${p.label}**：${p.description}`)
          .join('\n')
      : '- 暂未识别特定痛点，按通用最佳实践执行'

  const skillsSection =
    state.selectedSkills.length > 0
      ? state.selectedSkills.map((s) => `- \`${s}\``).join('\n')
      : '- 暂未选择特定技能'

  const prefsLines: string[] = []
  if (state.preferences.tdd) prefsLines.push('- 测试驱动开发：先写测试再写实现，确保覆盖核心路径')
  if (state.preferences.hooks) prefsLines.push('- 启用 Hook 拦截：对危险操作（删除、覆盖、生产接口）执行前置校验')
  if (state.preferences.strictMode) prefsLines.push('- 严格模式：禁止走捷径、省略步骤、敷衍实现')
  if (state.preferences.autoFix) prefsLines.push('- 自动修复：检测到错误后自动尝试修复并验证')
  if (state.preferences.knowledgeDocs) prefsLines.push('- 知识文档：将关键约定、决策、风格持久化到项目文档')
  if (state.preferences.multiTenant) prefsLines.push('- 多租户：所有数据访问必须带租户隔离上下文')
  if (state.preferences.streaming) prefsLines.push('- 流式输出：长任务采用流式输出，提升响应体验')
  if (state.preferences.rateLimit) prefsLines.push('- 速率限制：对工具调用与 LLM 请求施加速率限制')
  const prefsSection =
    prefsLines.length > 0 ? prefsLines.join('\n') : '- 暂未启用特殊偏好'

  return `# AGENTS.md

> 本文件由 T-agent 配置向导自动生成，描述项目背景与 Agent 协作约定。
> 借鉴 SCALE OS 配置器设计，所有 Agent 在介入项目前应先阅读本文件。

## 项目概览

- **目标操作系统**：${state.os}
- **协作 Agent**：${state.agent}
- **技术栈**：${state.architecture.framework} / ${state.architecture.language} / ${state.architecture.database} / ${state.architecture.styling}

## 已识别痛点

以下痛点在本项目中需重点防范：

${painsSection}

## 协作约定

### 执行原则
${prefsSection}

### 技能加载

本项目已启用以下技能，Agent 应在合适场景主动应用：

${skillsSection}

### 工作流程

1. **理解需求**：动手前先复述需求，确认理解一致
2. **制定计划**：复杂任务先拆解为子任务，明确依赖与验证点
3. **小步执行**：每步完成后自检，避免大范围变更
4. **验证完成**：完成前运行测试/构建，确认未引入回归
5. **同步状态**：关键节点及时同步进度与风险

### 禁止行为

- 禁止编造不存在的 API、库或文件路径（防幻觉）
- 禁止超出任务范围修改无关文件（防范围蔓延）
- 禁止未分析根因就重复相同方案（防暴力重试）
- 禁止未验证就声称完成（防过早终止）
- 禁止执行未授权的危险操作（防越权）
`
}

/**
 * 生成 CLAUDE.md 内容
 * 针对 Claude Code 的项目级指引
 */
export function generateClaudeMd(state: WizardState): string {
  const techStack = `${state.architecture.language} + ${state.architecture.framework} + ${state.architecture.database}`
  const skillsList =
    state.selectedSkills.length > 0
      ? state.selectedSkills.join('、')
      : '无'

  const tddNote = state.preferences.tdd
    ? '- 本项目采用 TDD：新增功能先写测试，修复 Bug 先写复现测试'
    : '- 本项目未强制 TDD，但鼓励为核心逻辑补充测试'

  const hooksNote = state.preferences.hooks
    ? '- 已启用 Hook 拦截：删除文件、修改配置、调用生产接口前需确认'
    : '- 未启用 Hook 拦截'

  const strictNote = state.preferences.strictMode
    ? '- 严格模式已启用：禁止省略步骤、走捷径、敷衍实现'
    : '- 严格模式未启用'

  return `# CLAUDE.md

> 本文件由 T-agent 配置向导自动生成，为 Claude Code 提供项目级指引。
> Claude Code 在每次会话开始时会自动读取本文件。

## 项目简介

本项目是一个基于 **${techStack}** 的应用，样式方案为 **${state.architecture.styling}**。
运行/开发环境为 **${state.os}**，主协作 Agent 为 **${state.agent}**。

## 技术栈

- **语言**：${state.architecture.language}
- **框架**：${state.architecture.framework}
- **数据库**：${state.architecture.database}
- **样式**：${state.architecture.styling}

## 协作约定

${tddNote}
${hooksNote}
${strictNote}

## 已加载技能

${skillsList}

## 常用命令

- 安装依赖：\`bun install\` 或 \`npm install\`
- 启动开发：\`bun run dev\` 或 \`npm run dev\`
- 运行测试：\`bun run test\` 或 \`npm run test\`
- 构建生产：\`bun run build\` 或 \`npm run build\`

## 代码风格

- 优先遵循项目既有风格，不擅自引入新的格式化工具
- 函数职责单一，命名清晰达意
- 注释解释"为什么"而非"是什么"
- 提交前确保通过 lint 与测试

## 注意事项

- 修改前先阅读相关代码，理解上下文
- 不修改与任务无关的文件
- 不编造不存在的 API 或库
- 完成后自测并报告变更范围
`
}

/**
 * 生成 hooks 配置对象
 * 根据偏好设置决定是否启用各类拦截
 */
function generateHooksConfig(state: WizardState): object {
  return {
    enabled: state.preferences.hooks,
    rules: [
      {
        id: 'no-delete-without-confirm',
        event: 'pre-tool',
        tool: 'delete_file',
        action: 'confirm',
        enabled: state.preferences.hooks,
      },
      {
        id: 'no-overwrite-config',
        event: 'pre-tool',
        tool: 'write_file',
        pattern: '**/{.env,*.config.*}',
        action: 'confirm',
        enabled: state.preferences.hooks,
      },
      {
        id: 'rate-limit',
        event: 'pre-tool',
        action: 'rate-limit',
        maxCalls: 60,
        windowMs: 60000,
        enabled: state.preferences.rateLimit,
      },
      {
        id: 'auto-fix-on-error',
        event: 'post-tool',
        on: 'error',
        action: 'auto-fix',
        maxRetries: 2,
        enabled: state.preferences.autoFix,
      },
    ],
    strictMode: state.preferences.strictMode,
  }
}

/**
 * 生成安装脚本
 * 根据操作系统生成对应的包管理命令
 */
export function generateInstallScript(state: WizardState): string {
  const skills = state.selectedSkills.join(' ')
  const header = `#!/usr/bin/env bash
# ====================================================
# T-agent 安装脚本（由配置向导自动生成）
# 目标系统：${state.os}
# 协作 Agent：${state.agent}
# ====================================================
set -e
`

  const osCommands = (() => {
    switch (state.os) {
      case 'macos':
        return `
# macOS：使用 Homebrew 安装基础依赖
if ! command -v brew >/dev/null 2>&1; then
  echo "未检测到 Homebrew，正在安装..."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
fi
brew update
brew install node bun git
`
      case 'linux':
        return `
# Linux：使用 apt 安装基础依赖
sudo apt-get update
sudo apt-get install -y curl git
# 安装 Node.js（通过 NodeSource）
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
# 安装 bun
if ! command -v bun >/dev/null 2>&1; then
  curl -fsSL https://bun.sh/install | bash
fi
`
      case 'windows':
        return `
# Windows：使用 winget 安装基础依赖
# 需在 PowerShell 中执行
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
winget install --id Oven-sh.Bun -e --accept-source-agreements --accept-package-agreements
winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
`
      default:
        return ''
    }
  })()

  const agentCommand = (() => {
    switch (state.agent) {
      case 'claude-code':
        return `
# 安装 Claude Code CLI
npm install -g @anthropic-ai/claude-code
`
      case 'cursor':
        return `
# Cursor 为桌面应用，请从官网下载：https://cursor.sh
# 或使用 winget（Windows）：
# winget install --id Cursor.Cursor
echo "请从 https://cursor.sh 下载并安装 Cursor"
`
      case 'trae':
        return `
# Trae 为桌面 IDE，请从官网下载：https://www.trae.ai
echo "请从 https://www.trae.ai 下载并安装 Trae"
`
      case 'codex-cli':
        return `
# 安装 Codex CLI
npm install -g @openai/codex-cli
`
      case 'gemini-cli':
        return `
# 安装 Gemini CLI
npm install -g @google/gemini-cli
`
      case 'opencode':
        return `
# 安装 OpenCode
npm install -g opencode-ai
`
      case 'hermes':
        return `
# Hermes 为 T-agent 内置运行时，无需额外安装
echo "Hermes 运行时已随 T-agent 一起部署"
`
      case 'custom':
        return `
# 自定义 Agent：请按项目文档手动安装
echo "请按项目文档手动安装自定义 Agent"
`
      default:
        return ''
    }
  })()

  const tail = `
# 安装项目依赖
bun install

# 初始化内置技能
bun run scripts/seed.ts

# 写入选中的技能（空格分隔）：${skills}
echo "已选技能：${skills}"

echo "✅ 安装完成，可使用 \`bun run dev\` 启动开发服务"
`

  return [header, osCommands, agentCommand, tail].join('\n')
}

/**
 * 生成 README 片段
 * 描述如何使用生成的配置
 */
function generateReadme(state: WizardState): string {
  return `## T-agent 配置向导产物

本段落由配置向导自动生成，描述当前项目的 Agent 协作配置。

### 配置摘要

| 项目 | 值 |
| --- | --- |
| 操作系统 | ${state.os} |
| 协作 Agent | ${state.agent} |
| 框架 | ${state.architecture.framework} |
| 语言 | ${state.architecture.language} |
| 数据库 | ${state.architecture.database} |
| 样式 | ${state.architecture.styling} |
| 已选技能 | ${state.selectedSkills.length > 0 ? state.selectedSkills.join('、') : '无'} |

### 偏好设置

- TDD：${state.preferences.tdd ? '✅' : '❌'}
- Hook 拦截：${state.preferences.hooks ? '✅' : '❌'}
- 严格模式：${state.preferences.strictMode ? '✅' : '❌'}
- 自动修复：${state.preferences.autoFix ? '✅' : '❌'}
- 知识文档：${state.preferences.knowledgeDocs ? '✅' : '❌'}
- 多租户：${state.preferences.multiTenant ? '✅' : '❌'}
- 流式输出：${state.preferences.streaming ? '✅' : '❌'}
- 速率限制：${state.preferences.rateLimit ? '✅' : '❌'}

### 使用方式

1. 将 \`AGENTS.md\` 与 \`CLAUDE.md\` 放置在项目根目录
2. 执行安装脚本完成依赖安装
3. 启动开发服务后，Agent 会自动读取上述配置文件

### 痛点防护

${state.painPoints
  .filter((p) => p.selected)
  .map((p) => `- **${p.label}**：${p.description}`)
  .join('\n') || '暂未识别特定痛点'}
`
}
