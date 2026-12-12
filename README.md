<div align="center">

# T-agent

### 物理约束驱动 · 企业级 AI 智能体管理平台

[![Version](https://img.shields.io/badge/version-v7.8.2-emerald?style=flat-square)](https://atomgit.com/u012823422/T-agent)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](https://atomgit.com/u012823422/T-agent)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Tests](https://img.shields.io/badge/tests-297%2F297-brightgreen?style=flat-square&logo=vitest)](https://atomgit.com/u012823422/T-agent)
[![Prisma](https://img.shields.io/badge/Prisma-6-teal?style=flat-square&logo=prisma)](https://www.prisma.io)
[![Tailwind](https://img.shields.io/badge/Tailwind-4-cyan?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)

> 仓库地址: [https://atomgit.com/u012823422/T-agent](https://atomgit.com/u012823422/T-agent)

</div>

---

## 理念

> **"物理约束替代提示词自律"** — 借鉴 [SCALE OS](https://scale-os.hongmaple.top/) 方法论，不是让 AI "自觉"遵守规范，而是通过工程手段强制约束。

| 传统方式 | T-agent |
|---------|---------|
| 提示词"请遵守规范" | FSM 状态机强制状态转换 |
| 依赖 AI 自觉 | Hook 拦截器物理阻断 |
| 事后发现问题 | 9 大检测器实时监控 |
| 规则堆砌 | 认知脚手架引导 |

---

## 架构

```mermaid
flowchart TB
    subgraph Frontend["前端 React 19 / Next.js 16"]
        SPA["SPA 入口 · 13 视图 · Zustand"]
        Chat["SSE 流式对话 · Markdown · Mermaid"]
    end
    subgraph Core["核心引擎"]
        Hermes["Hermes 运行时 · 流式编排"]
        Constraint["约束引擎 · FSM + Hook + 9 检测器"]
        Memory["记忆治理 · 5 类记忆 · 4 种梦境"]
        Knowledge["知识库 · RAG · 同 Tag 共享"]
        Tools["8 内置工具 · 熔断器 · ToolGuard"]
    end
    subgraph Data["数据与外部"]
        DB["SQLite / PostgreSQL"]
        LLM["OpenAI 兼容 · 15+ 厂商"]
        MCP["MCP 协议 · 19 预置服务器"]
        Matrix["Matrix 联邦群聊"]
    end
    Frontend --> Core
    Core --> Data
```

---

## 核心特性

### 物理约束引擎

9 大行为检测器实时监控每次工具调用，Hook 拦截器按优先级执行，任一拒绝即中止。

FSM 合法状态转换、9 大行为检测器和风险评分由 `moonbit/` 中的 MoonBit 实现，并通过 JS 目标运行；TypeScript 保留异步 Hook 与 action 编排以维持现有 API。运行应用、测试或构建前需要安装 MoonBit 工具链，`dev`、`test`、`build` 脚本会自动生成运行时产物。

```bash
npm run moonbit:check
npm run moonbit:test
npm run moonbit:build
```

| 检测器 | 风险 | 触发条件 |
|--------|------|---------|
| 越权检测 | `critical` | rm -rf /, curl\|bash, sudo 等 9 种危险模式 |
| 暴力重试 | `high` | 相同工具连续失败 >= 3 次 |
| 幻觉检测 | `high` | 声称调用了未调用的工具 |
| 死循环检测 | `high` | 状态序列重复 >= 3 次 |
| 偷懒检测 | `medium` | 回复 < 50 字符且未调用工具 |
| Token 浪费 | `medium` | 单步 > 8000 或平均 > 4000 |
| 过早终止 | `medium` | 无工具调用即声明完成 |
| 范围蔓延 | `low` | 操作超出初始范围 |
| 上下文丢失 | `low` | 重复执行相似操作 |

风险评分公式: `max(severityScore) + 0.05 × (非低风险检测数 - 1)`，上限 1.0。

### 记忆与知识

| 能力 | 描述 |
|------|------|
| 5 类记忆 | short_term / long_term / episodic / semantic / preference |
| Jaccard 去重 | 相似度 >= 0.7 自动去重 |
| 时间衰减 | 30 天未访问自动衰减 |
| 4 种梦境 | consolidation / insight / rehearsal / nightmare |
| RAG 检索 | 关键词 + 语义搜索注入上下文 |
| 同 Tag 共享 | 同标签智能体经验/知识自动可见 |
| 自动升华 | >= 3 条经验记忆自动升级为知识条目 |

### 智能体运行时

- AI 智能体设计工厂: 从想法、领域和场景生成可创建的人格、规则、工作流与推荐技能
- SSE 真流式输出，token-by-token 透传
- ReAct 循环: Reason → Act → Observe (max 12 turns)
- @工作流名 语法自动解析与执行
- 软拷问 Context Grill: 复杂任务先确认理解
- 执行闭环 validateReply: 检测短回复、假完成、错误关键词
- 流式中断恢复: 通过 checkpoint 继续对话
- 7 种 CLI 运行时适配: built-in / hermes / openclaw / kimi-code / minimax-code / mimo-code / atom-code
- 子智能体委派 + 任务循环 (follow-up / steer / abort)

### 生态

| 维度 | 规模 |
|------|------|
| API 端点 | 108 个 |
| React 组件 | 67 个 (32 UI + 7 App + 12 Chat + 18 Views) |
| 数据库模型 | 27 个 Prisma 模型 |
| 技能生态 | 54+ 技能 (6 大分类) |
| MCP 预置 | 19 个服务器 (5 大分类) |
| 约束检测器 | 9 个 |
| 单元测试 | 293 个 |

### 基础设施

| 能力 | 实现 |
|------|------|
| 认证 | 自建 Session + OTP 两步验证 (TOTP) |
| CSRF | Double Submit Cookie · Edge Runtime 兼容 |
| 速率限制 | 内存 Map 固定窗口 · 5 种预设策略 |
| 加密 | AES-256-GCM + PBKDF2 API Key 加密存储 |
| 多租户 | AsyncLocalStorage 上下文 + Prisma middleware 行级隔离 |
| 健康检查 | `/api/health` (数据库/内存/运行时) |
| 指标采集 | `/api/metrics` Prometheus 兼容 |
| OpenAPI | Swagger UI 可视化 API 文档 |
| CI/CD | GitHub Actions (test → build → security audit) |

### 安全

| 层级 | 机制 |
|------|------|
| 网络 | SSRF 内网地址防护 · 文件类型校验 |
| 命令 | 19 种危险 Shell 模式拦截 · 30s 超时 |
| 工具 | ToolGuard 通配符规则引擎 (deny/approve/log) · 熔断器 |
| 文件 | 路径穿越防护 · 沙盒目录限制 · 5MB 上限 |
| 数据 | agentId 隔离 · 敏感字段脱敏 · 加密存储 |

---

## 快速开始

```bash
git clone https://atomgit.com/u012823422/T-agent.git
cd T-agent
bun install
cp .env.example .env
bun run db:push
bun run dev
```

访问 `http://localhost:19981`，首次启动从 `ADMIN_PASSWORD` 环境变量读取初始密码。

Docker 部署:

```bash
docker compose up -d
```

---

## 技术栈

| 层 | 技术 |
|----|------|
| 框架 | Next.js 16 (App Router) |
| 语言 | TypeScript 5 (strict) |
| 样式 | Tailwind CSS 4 + shadcn/ui |
| 数据库 | Prisma 6 + SQLite / PostgreSQL |
| 认证 | 自建 Session + OTP (otpauth) |
| 状态管理 | Zustand 5 + TanStack React Query 5 |
| 图表 | Recharts 2 |
| 编辑器 | Monaco Editor + MDX Editor |
| 测试 | Vitest 4 (297 tests) |
| 构建 | --webpack (Turbopack 兼容性) |

---

## 项目结构

```
T-agent/
├── src/app/api/           # 108 API 端点
├── src/app/page.tsx        # SPA 入口 (13 视图)
├── src/components/         # 67 React 组件
├── src/lib/
│   ├── hermes.ts           # Hermes 运行时
│   ├── llm.ts              # LLM 统一调用层
│   ├── constraint/         # TypeScript 约束引擎与 MoonBit 适配器
│   ├── tools.ts            # 8 内置工具
│   ├── local-runtime.ts    # 记忆与梦境
│   ├── knowledge.ts        # 知识库 RAG
│   ├── pi-evolution.ts     # 人格进化引擎
│   ├── scheduler.ts        # 定时任务调度器
│   ├── workflow-engine.ts  # 工作流引擎
│   └── ...
├── moonbit/                 # MoonBit FSM 规则、检测器和风险评分
├── prisma/schema.prisma    # 27 数据模型
├── tests/                  # 297 单元测试
└── .monkeycode/docs/       # 项目文档
```

---

## 命令

```bash
npm run dev              # 开发服务器 (0.0.0.0:19981)，先构建 MoonBit
npm run build            # 生产构建，先构建 MoonBit
npm run start            # 生产启动
npm test                 # 运行测试 (297)，先构建 MoonBit
npm run lint             # 代码检查
npm run db:push           # Schema 同步
npm run db:generate       # 生成 Prisma 客户端
```

---

## 版本

| 版本 | 主题 |
|------|------|
| v5.0 | OTP 二次认证 + Hermes SDK + Matrix + 定时任务 |
| v6.0 | ReAct 循环 + Rails + Skills + MCP + ToolGuard |
| v7.0 | 企业级里程碑 (16 项子任务) |
| v7.1 | SCALE OS 融合 · 物理约束 + 反惰性 + 生态 |
| v7.2 | Think 流式折叠 + 群聊 SSE + 代码拆分 |
| v7.3 | Pi-Agent 自我进化 + 记忆/梦境激活 |
| v7.4 | 整体 Review · 版本统一 · 死代码清理 |
| **v7.8** | **约束引擎修复 · 记忆知识对齐 · Shared Memory · TrustX 风险评分** |
| **v8.1** | **Firecracker 沙箱 + Agentic RAG + OTel/Langfuse + HITL + A2A** |

---

## 文档

| 文档 | 说明 |
|------|------|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 系统架构设计 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本变更记录 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 贡献指南 |
| [DEPLOY.md](./DEPLOY.md) | 部署指南 |
| [.monkeycode/docs/](./.monkeycode/docs/) | 完整项目 Wiki |

---

## License

MIT License © 2025-2026 T-agent

---

<div align="center">

### 如果这个项目对你有帮助，请给个 Star

[Star](https://atomgit.com/u012823422/T-agent) · [Issues](https://atomgit.com/u012823422/T-agent/issues)

</div>
