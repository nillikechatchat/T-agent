# ⚙️ 配置向导

> T-agent v7.1.0 内置 7 步配置向导，借鉴 SCALE OS 配置器，3 分钟生成专属配置

---

## 🎯 配置流程

```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│  Step 1        Step 2        Step 3        Step 4       │
│  系统选择  ──▶  Agent 选择 ──▶ 痛点诊断 ──▶ 架构预设    │
│                                                         │
│  Step 5        Step 6        Step 7                    │
│  技能选择  ──▶  偏好设置  ──▶  生成配置                 │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

---

## Step 1: 系统选择

选择你的操作系统，用于生成对应的安装脚本。

| 选项 | 安装命令前缀 |
|------|------------|
| macOS | `brew install` |
| Linux | `apt install` |
| Windows | `winget install` |

---

## Step 2: Agent 选择

选择你使用的 AI 编码平台。

| 选项 | 说明 |
|------|------|
| claude-code | Claude Code CLI |
| cursor | Cursor IDE |
| trae | Trae IDE |
| codex-cli | OpenAI Codex CLI |
| gemini-cli | Gemini CLI |
| opencode | OpenCode |
| hermes | Hermes Agent（内置） |
| custom | 自定义 |

---

## Step 3: 痛点诊断

选择你遇到的问题，向导会根据痛点推荐配置。

| 痛点 ID | 标签 | 描述 | 推荐配置 |
|---------|------|------|---------|
| `ai-lazy` | AI 偷懒 | AI 跳过必要步骤、回复过短 | 启用 Hook + 反惰性机制 |
| `brute-retry` | 暴力重试 | 相同操作连续失败 | 启用 Hook + 任务规划技能 |
| `hallucination` | 幻觉 | 编造结果 | 启用严格模式 + 事实核查 |
| `overreach` | 越权 | 执行危险操作 | 启用 Hook + 安全审计 |
| `context-loss` | 上下文丢失 | 遗忘关键信息 | 启用记忆模块 + 上下文压缩 |
| `scope-creep` | 范围蔓延 | 超出任务范围 | 启用严格模式 + 任务规划 |
| `premature-end` | 过早终止 | 任务未完成就声明完成 | 启用 Hook + QA 循环 |
| `token-waste` | Token 浪费 | 单轮消耗过多 | 启用上下文压缩 + 精简模式 |

---

## Step 4: 架构预设

选择你的技术栈。

| 预设 | 框架 | 数据库 | 语言 | 样式 |
|------|------|--------|------|------|
| Next.js 全栈 | Next.js | PostgreSQL | TypeScript | Tailwind |
| React SPA | React | MySQL | JavaScript | CSS Modules |
| Vue 全栈 | Vue | MongoDB | TypeScript | Tailwind |
| Node.js 后端 | Node.js | PostgreSQL | TypeScript | - |
| Python 后端 | Python | MySQL | Python | - |
| 自定义 | 自定义 | 自定义 | 自定义 | 自定义 |

---

## Step 5: 技能选择

从 54+ 技能中选择你需要的。详见 [SKILLS.md](./SKILLS.md)。

**推荐组合**：

| 场景 | 推荐技能 |
|------|---------|
| 日常开发 | autopilot + code-review + git-master + ultra-qa |
| 安全审计 | security-audit + bug-preventor + dependency-check |
| 文档写作 | doc-writer + diagram-generator + summarizer |
| 数据分析 | data-scientist + database-optimizer + performance-profile |
| DevOps | devops-engineer + ci-cd-builder + deploy-assistant + monitoring-setup |

---

## Step 6: 偏好设置

| 偏好 | 说明 | 默认 |
|------|------|------|
| `tdd` | 测试驱动开发 | false |
| `hooks` | 启用 Hook 拦截 | true |
| `strictMode` | 严格模式 | false |
| `autoFix` | 自动修复 | true |
| `knowledgeDocs` | 知识文档 | true |
| `multiTenant` | 多租户 | false |
| `streaming` | 流式输出 | true |
| `rateLimit` | 速率限制 | true |

---

## Step 7: 生成配置

向导会生成以下文件：

### AGENTS.md

```markdown
# Agent 配置

## 项目概览
- 项目名称：xxx
- 技术栈：Next.js + TypeScript + PostgreSQL
- 架构：App Router + Tailwind

## 痛点防护
- AI 偷懒：启用 Hook 拦截 + 反惰性机制
- 暴力重试：最大重试 3 次
- 越权：禁止 rm -rf / /etc/passwd

## 协作约定
- 提交前必须运行测试
- 遵循 Conventional Commits
- 代码必须有中文注释

## 禁止行为
- 不要跳过测试步骤
- 不要暴力重试
- 不要执行危险操作
```

### CLAUDE.md

```markdown
# Claude 配置

## 技术栈
- Next.js 16 (App Router)
- TypeScript 5
- Tailwind CSS 4
- Prisma 6

## 常用命令
- bun run dev
- bun run test
- bun run build

## 代码风格
- 文件：kebab-case.ts
- 组件：PascalCase.tsx
- 注释：中文
```

### install.sh

```bash
#!/bin/bash
# T-agent 配置向导生成的安装脚本
# 生成时间：2026-06-23

# 安装 CLI 工具
brew install gh jq ripgrep fd bat

# 安装 Agent
npm install -g @anthropic-ai/claude-code

# 配置 MCP 服务器
claude mcp add memory -- npx -y @modelcontextprotocol/server-memory
claude mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem
```

---

## 📖 使用方式

### API 访问

```bash
# 获取向导初始状态和选项
GET /api/wizard

# 提交配置状态，生成配置
POST /api/wizard
Content-Type: application/json
{
  "os": "macos",
  "agent": "claude-code",
  "painPoints": [...],
  "architecture": {...},
  "selectedSkills": [...],
  "preferences": {...}
}

# 生成完整配置（支持下载）
POST /api/wizard/config?download=true
```

### 编程式访问

```typescript
import {
  createInitialState,
  getPainPoints,
  getArchitecturePresets,
  diagnosePainPoints,
  generateConfig,
  generateAgentsMd,
  generateClaudeMd,
  generateInstallScript
} from '@/lib/wizard-config'

// 创建初始状态
const state = createInitialState()

// 获取痛点列表
const pains = getPainPoints()

// 根据痛点推荐配置
const recommendation = diagnosePainPoints(selectedPains)

// 生成完整配置
const config = generateConfig(finalState)
// config.agentConfig     → AGENTS.md 内容
// config.claudeConfig    → CLAUDE.md 内容
// config.installScript   → 安装脚本
// config.skillsList      → 选中的技能
```

---

## 🎯 最佳实践

### 场景 1：个人开发者

```
系统：macOS
Agent：claude-code
痛点：ai-lazy, context-loss
架构：Next.js 全栈
技能：autopilot, code-review, git-master, learner
偏好：hooks=true, streaming=true, autoFix=true
```

### 场景 2：企业团队

```
系统：Linux
Agent：cursor
痛点：overreach, scope-creep, token-waste
架构：Node.js 后端
技能：security-audit, ci-cd-builder, monitoring-setup, team
偏好：hooks=true, strictMode=true, multiTenant=true, rateLimit=true
```

### 场景 3：安全审计

```
系统：Linux
Agent：codex-cli
痛点：overreach, hallucination
架构：Python 后端
技能：security-audit, bug-preventor, dependency-check, fact-checker
偏好：hooks=true, strictMode=true, autoFix=false
```

---

*Powered by T-agent v7.1.2 · 借鉴 SCALE OS 配置器*
