<div align="center">

# 🧠 T-agent

### 企业级 AI 智能体管理平台

**物理约束 · 反惰性机制 · 真流式输出 · 多租户 · 54+ 技能生态 · 19 MCP 预置**

*借鉴 [SCALE OS](https://scale-os.hongmaple.top/) 方法论，以"物理约束替代提示词自律"为核心哲学*

[![Version](https://img.shields.io/badge/version-v7.8.2-emerald?style=flat-square&logo=semver)](https://gitcode.com/u012823422/T-agent)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square&logo=opensourceinitiative)](https://gitcode.com/u012823422/T-agent)
[![Build](https://img.shields.io/badge/build-passing-brightgreen?style=flat-square&logo=githubactions)](https://gitcode.com/u012823422/T-agent)
[![Tests](https://img.shields.io/badge/tests-169%2F169-brightgreen?style=flat-square&logo=vitest)](https://gitcode.com/u012823422/T-agent)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Prisma](https://img.shields.io/badge/Prisma-6-teal?style=flat-square&logo=prisma)](https://www.prisma.io)
[![Tailwind](https://img.shields.io/badge/Tailwind-4-cyan?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)

> 仓库地址: [https://atomgit.com/u012823422/T-agent](https://atomgit.com/u012823422/T-agent)

</div>

---

## 📖 简介

T-agent 是一个**企业级 AI 智能体管理平台**，融合 SCALE OS 方法论，以"**物理约束替代提示词自律**"为核心哲学。不是让 AI "自觉"遵守规范，而是通过工程手段强制约束。

### 🎯 核心哲学

> **"物理约束替代提示词自律"** — 不是规则手册，是认知脚手架

| 传统方式 | T-agent 方式 |
|---------|-------------|
| 提示词"请遵守规范" | FSM 状态机强制状态转换 |
| 依赖 AI 自觉 | Hook 拦截器物理阻断 |
| 事后发现问题 | 9 大检测器实时监控 |
| 规则堆砌 | 认知脚手架引导 |

---

## ✨ 核心特性

### 🔒 物理约束层（借鉴 SCALE OS）

| 组件 | 文件 | 能力 |
|------|------|------|
| **FSM 状态机** | `src/lib/constraint/fsm.ts` | 7 状态 + 合法转换映射，非法转换抛错 |
| **Hook 拦截器** | `src/lib/constraint/hooks.ts` | 7 种 Hook 类型，优先级排序，任一拒绝即中止 |
| **9 大检测器** | `src/lib/constraint/detectors.ts` | 偷懒/暴力重试/越权/幻觉/死循环/Token浪费/上下文丢失/过早终止/范围蔓延 |
| **约束引擎** | `src/lib/constraint/index.ts` | 集成 FSM + Hook + 9 大检测器 + riskScore 风险评分（0-1） |
| **反惰性机制** | `src/lib/anti-lazy.ts` | 5 维检测 + 自动纠正提示注入 |

### 🧠 智能体核心能力

- **ReAct 循环**：Reason → Act → Observe 迭代（maxTurns 可配）
- **真流式输出**：token-by-token SSE 透传（OpenAI/Anthropic/Google）
- **Rails 钩子系统**：SafetyRail / TaskCompletionRail / TokenLimitRail / LoggingRail
- **子智能体**：createSubagent + 独立工作区 + 异步执行
- **任务循环控制**：follow_up / steer / abort
- **记忆模块**：艾宾浩斯遗忘曲线 + 做梦整理 + 洞察生成 + **Shared Selective Memory**（同 tag 智能体经验共享）
- **知识库**：RAG 检索增强 + `searchKnowledge` 语义搜索 + **agentId 隔离** + **同 tag 共享** + 记忆→知识库自动升级管线

### 🧩 技能生态（54+ 技能）

| 分类 | 数量 | 代表技能 |
|------|------|----------|
| 🔄 开发生命周期 | 16 | autopilot / ralph / ultrawork / team / ralplan |
| 🛡️ 质量与安全 | 10 | ultra-qa / ccg / security-audit / performance-profile |
| 🔧 工具与平台 | 10 | git-master / docker-helper / ci-cd-builder |
| 🎨 创意与媒体 | 5 | ui-designer / ppt-master / doc-writer |
| 🧠 知识增强 | 8 | learner / remember / self-improve / context-compressor |
| 👥 角色预设 | 5 | architect / devops-engineer / data-scientist |

### 🔌 MCP 服务器目录（19 个预置）

| 分类 | 服务器 |
|------|--------|
| 🗄️ 数据存储 | memory / filesystem / supabase / postgresql |
| 🎨 设计开发 | figma / github / context7 / sequential-thinking |
| 📊 监控通讯 | sentry / slack / email / websocket |
| 🔍 搜索智能 | brave-search / perplexity / tavily / exa |
| 📋 项目管理 | linear / notion / jira |

### 🏗️ 企业级基础设施

| 能力 | 实现 |
|------|------|
| **CSRF 防护** | Double Submit Cookie 模式，Edge Runtime 兼容 |
| **速率限制** | 内存 Map 固定窗口，5 种预设策略（login/otp/api/write/mcp） |
| **结构化日志** | pino 兼容 + AsyncLocalStorage 请求追踪 |
| **LRU 缓存层** | TTL + LRU 淘汰 + 命中率统计 + `cached()` 装饰器 |
| **健康检查** | `/api/health` 公开端点（数据库/内存/运行时） |
| **指标采集** | `/api/metrics` 请求计数/响应时间/错误率 |
| **PostgreSQL** | 双模式支持（SQLite + PostgreSQL 自动判断） |
| **多租户** | AsyncLocalStorage 租户上下文 + Prisma middleware 行级隔离 |
| **CI/CD** | GitHub Actions（test → build → security audit） |
| **OpenAPI 3.0** | Swagger UI 可视化 API 文档 |
| **WASM 沙箱** | 子进程隔离 + ToolCapability 权限系统 |

### ⚙️ 配置向导（7 步 Onboarding）

```
系统选择 → Agent 选择 → 痛点诊断 → 架构预设 → 技能选择 → 偏好设置 → 生成配置
```

- 9 个痛点检测：AI偷懒 / 暴力重试 / 幻觉 / 越权 / 上下文丢失 / 范围蔓延 / 过早终止 / Token浪费 / 死循环
- 自动生成 `AGENTS.md` / `CLAUDE.md` / 安装脚本

### ⌨️ CLI 工具链（8 个工具）

| 工具 | 分类 | 必装 |
|------|------|------|
| gh | Git 操作 | ✅ 核心 |
| jq | JSON 处理 | ✅ 核心 |
| ripgrep | 代码搜索 | ✅ 核心 |
| fd | 文件查找 | ✅ 核心 |
| bat | 代码查看 | ✅ 核心 |
| aws-cli | 云服务 | 可选 |
| gcloud | 云服务 | 可选 |
| sentry-cli | 错误追踪 | 可选 |

---

## 🚀 快速开始

### 一键安装

```bash
git clone https://gitcode.com/u012823422/T-agent.git
cd T-agent
chmod +x install.sh
./install.sh
```

### Docker 部署

```bash
docker compose up -d
```

详见 [DEPLOY.md](./DEPLOY.md) 了解环境变量、Nginx 反向代理与持久化配置。

### 手动安装（开发环境）

```bash
bun install
cp .env.example .env  # 编辑配置
bun run db:push
bun run scripts/seed.ts
bun run dev
```

访问 `http://localhost:3000`，首次启动时从 `ADMIN_PASSWORD` 环境变量读取初始密码（不设则随机生成并打印到控制台）

### PostgreSQL 模式

```bash
# .env 中设置
DATABASE_URL="postgresql://user:pass@localhost:5432/tagent"
DATABASE_CONNECTION_LIMIT=10
```

---

## 🛠️ 技术栈

| 层 | 技术 | 版本 |
|----|------|------|
| 框架 | Next.js (App Router / Turbopack) | 16 |
| 语言 | TypeScript | 5 |
| 样式 | Tailwind CSS + shadcn/ui | 4 |
| 数据库 | Prisma + SQLite / PostgreSQL | 6 |
| 认证 | 自建 Session + OTP (otpauth) | - |
| 测试 | Vitest | 4 |
| Markdown | react-markdown + remark-gfm + Prism | - |
| 图表 | Recharts | - |
| CI/CD | GitHub Actions | - |

---

## 📁 项目结构

```
T-agent/
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── api/                      # 90+ API 端点
│   │   │   ├── agents/               # 智能体管理
│   │   │   ├── auth/                 # 认证 + OTP + CSRF
│   │   │   ├── conversations/        # 对话 + 流式输出
│   │   │   ├── health/               # 健康检查
│   │   │   ├── metrics/              # 指标采集
│   │   │   ├── mcp/                  # MCP 客户端
│   │   │   ├── plugins/              # 插件市场
│   │   │   ├── skills/               # 技能管理
│   │   │   ├── tasks/                # 任务 + 定时调度
│   │   │   ├── tenant/               # 多租户
│   │   │   ├── wizard/               # 配置向导
│   │   │   ├── workflows/            # 工作流编排
│   │   │   └── ...
│   │   ├── login/                    # 登录页面
│   │   ├── error.tsx                 # 全局错误页
│   │   ├── loading.tsx               # 全局加载页
│   │   └── page.tsx                  # 主页面（18 视图）
│   ├── components/
│   │   ├── app/                      # 应用组件
│   │   ├── chat/                     # Markdown + a2ui 渲染
│   │   ├── ui/                       # shadcn/ui 组件库（40+）
│   │   ├── views/                    # 18 个视图组件
│   │   ├── error-boundary.tsx        # React Error Boundary
│   │   └── page-skeleton.tsx         # 加载骨架
│   ├── lib/
│   │   ├── constraint/               # 🆕 物理约束层
│   │   │   ├── fsm.ts                # FSM 状态机
│   │   │   ├── hooks.ts              # Hook 拦截器
│   │   │   ├── detectors.ts          # 9 大检测器
│   │   │   └── index.ts              # 约束引擎
│   │   ├── anti-lazy.ts              # 🆕 反惰性机制
│   │   ├── skills-catalog.ts         # 🆕 54+ 技能生态
│   │   ├── mcp-catalog.ts            # 🆕 19 MCP 预置
│   │   ├── wizard-config.ts          # 🆕 配置向导
│   │   ├── cli-tools.ts              # 🆕 CLI 工具链
│   │   ├── cache.ts                  # LRU 缓存层
│   │   ├── csrf.ts                   # CSRF 防护
│   │   ├── rate-limit.ts             # 速率限制
│   │   ├── logger.ts                 # 结构化日志
│   │   ├── metrics.ts                # 指标采集
│   │   ├── tenant.ts                 # 多租户
│   │   ├── sandbox.ts                # WASM 沙箱
│   │   ├── plugin-market.ts          # 插件市场
│   │   ├── openapi.ts                # OpenAPI 3.0
│   │   ├── pagination.ts             # 分页工具
│   │   ├── hermes.ts                 # Hermes 底座运行时
│   │   ├── llm.ts                    # 多厂商模型路由 + 真流式
│   │   ├── workflow-engine.ts        # 工作流引擎
│   │   ├── memory-context.ts         # 记忆上下文
│   │   ├── scheduler.ts              # 定时任务调度器
│   │   ├── db.ts                     # 数据库（双模式）
│   │   ├── auth.ts                   # 认证 + OTP
│   │   └── version.ts                # 版本管理
│   └── proxy.ts                      # Edge Middleware（CSRF + 鉴权）
├── prisma/
│   ├── schema.prisma                 # SQLite Schema
│   └── schema.postgresql.prisma      # PostgreSQL Schema
├── tests/                            # 单元测试（116 个）
├── .github/workflows/ci.yml          # CI/CD 流水线
├── mini-services/matrix-bridge/      # Matrix 协议桥接
├── Dockerfile                        # Docker 构建
├── docker-compose.yml                # Docker Compose
├── install.sh                        # 一键安装脚本
├── CHANGELOG.md                      # 更新日志
├── ARCHITECTURE.md                   # 架构文档
└── CONTRIBUTING.md                   # 贡献指南
```

---

## 📜 命令

```bash
# 开发
bun run dev              # 开发服务器
bun run build            # 生产构建
bun run start            # 生产启动
bun run lint             # 代码检查

# 测试
bun run test             # 运行测试
bun run test:watch       # 监听模式
bun run test:coverage    # 覆盖率报告

# 数据库
bun run db:push          # Schema 同步
bun run db:generate      # 生成客户端
bun run db:migrate       # 迁移
bun run db:reset         # 重置
```

---

## 📊 平台能力一览

| 维度 | 数量 | 说明 |
|------|------|------|
| API 端点 | 90+ | 覆盖智能体/对话/任务/工作流/认证/监控等 |
| 视图组件 | 18 | 仪表盘/智能体/对话/任务/工作流/记忆/技能等 |
| UI 组件 | 40+ | shadcn/ui 完整组件库 |
| 技能生态 | 54 | 6 大分类，核心必装 + 推荐 + 可选 |
| MCP 服务器 | 19 | 5 大分类，预置安装命令 |
| CLI 工具 | 8 | 5 核心 + 3 可选 |
| 检测器 | 9 | 偷懒/暴力重试/越权/幻觉/死循环等 |
| 单元测试 | 116 | 覆盖核心模块 |
| LLM 厂商 | 15+ | OpenAI/Anthropic/Google/百度/阿里等 |

---

## 🗺️ 版本路线图

| 版本 | 主题 | 状态 |
|------|------|------|
| v5.0.0 | 登录二次认证 + Hermes SDK 化 + Matrix + 定时任务 | ✅ |
| v6.0.0 | ReAct 循环 + Rails + Skills + MCP + ToolGuard | ✅ |
| v6.1.0 | 7 个 Critical 安全修复 + 12 个 High 修复 | ✅ |
| v7.0.0 | 企业级产品里程碑（16 项子任务） | ✅ |
| v7.1.0 | SCALE OS 方法论融合（物理约束 + 反惰性 + 生态） | ✅ |
| v7.1.1 | CSRF 自动下发 + 菜单 12→8 + 技能上传 + Matrix 增强 | ✅ |
| **v7.1.2** | **tags 修复 + NaN 修复 + 一键优化 + 数据中心现代化 UI + 配置精简** | ✅ |
| **v7.2.0** | **Think 流式折叠 + 群聊 SSE + 常量集中 + 文件限制 + 代码拆分 + 测试补全** | ✅ |
| v7.3.0 | Pi-Agent 自我进化 + 记忆/做梦模块激活 | ✅ |
| v7.4.0 | 整体 Review 修复（版本统一、硬编码清理、死代码删除、模块拆分） | ✅ |
| v8.0.0 | 分布式部署 + Kubernetes + Prometheus 监控 | 📋 |

---

## 📋 更新日志

详见 [CHANGELOG.md](./CHANGELOG.md)

---

## 🤝 贡献

详见 [CONTRIBUTING.md](./CONTRIBUTING.md)

---

## 📄 License

MIT License © 2025-2026 T-agent

---

## 🙏 致谢

- [SCALE OS](https://scale-os.hongmaple.top/) — 物理约束方法论启发
- [Next.js](https://nextjs.org/) — React 全栈框架
- [Prisma](https://www.prisma.io/) — 类型安全 ORM
- [shadcn/ui](https://ui.shadcn.com/) — UI 组件库
- [Vitest](https://vitest.dev/) — 测试框架

---

<div align="center">

**如果这个项目对你有帮助，请给个 ⭐ Star 支持一下！**

[⭐ Star](https://gitcode.com/u012823422/T-agent) · 
[📥 Clone](https://gitcode.com/u012823422/T-agent.git) · 
[🐛 Issues](https://gitcode.com/u012823422/T-agent/issues) · 
[💬 Discussions](https://gitcode.com/u012823422/T-agent/discussions)

**Built with ❤️ and AI · Powered by T-agent v7.7.1**

</div>
