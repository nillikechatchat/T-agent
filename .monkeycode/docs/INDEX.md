# T-agent 文档

T-agent v7.8.2 的完整技术文档。涵盖系统架构、API 接口、开发指南和核心概念，面向开发者和贡献者。

**快速链接**: [架构](./ARCHITECTURE.md) | [接口](./INTERFACES.md) | [开发者指南](./DEVELOPER_GUIDE.md)

---

## 核心文档

### [架构](./ARCHITECTURE.md)
系统设计、技术栈、组件结构和数据流程。从这里开始了解系统如何运作。

### [接口](./INTERFACES.md)
108 个 HTTP API 端点、SSE 流式协议、前端状态管理和组件通信规范。

### [开发者指南](./DEVELOPER_GUIDE.md)
环境搭建、开发工作流、编码规范和常见任务。贡献者必读。

---

## 模块

| 模块 | 描述 |
|------|------|
| [src/lib/](./模块/lib.md) | 核心业务逻辑层：Hermes 运行时、LLM 调用、约束引擎、工具系统、记忆治理 |
| [src/app/api/](./模块/api.md) | API 路由处理器：智能体、对话、工作流、任务、知识库、MCP、Matrix |
| [src/components/](./模块/components.md) | React 组件：UI 基础组件、聊天引擎、视图组件、应用壳层 |
| [prisma/](./模块/database.md) | 数据库：Prisma schema、27 个数据模型、关系定义 |

---

## 核心概念

理解这些领域概念有助于导航代码库：

| 概念 | 描述 |
|------|------|
| [Agent (智能体)](./专有概念/Agent.md) | 系统核心实体，带系统提示词、模型配置和运行时能力的 AI 智能体 |
| [Hermes Runtime (Hermes 运行时)](./专有概念/Hermes-Runtime.md) | 底座 LLM 调用编排引擎，管理流式对话、工具调用和约束检查 |
| [Constraint Engine (约束引擎)](./专有概念/Constraint-Engine.md) | 物理级行为约束系统，集成 FSM 状态机、Hook 拦截和 9 大检测器 |
| [Memory & Dream (记忆与梦境)](./专有概念/Memory-Dream.md) | 智能体记忆治理系统，支持 5 类记忆和 4 种梦境机制 |
| [Knowledge Base (知识库)](./专有概念/Knowledge-Base.md) | RAG 知识检索系统，支持跨智能体 Shared Selective Memory |
| [Agent (智能体)](./专有概念/Agent.md) | 包含 AI 设计工厂生成的人格、系统提示词与推荐技能绑定 |

---

## 入门指南

### 项目新人

按此路径学习：
1. **[架构](./ARCHITECTURE.md)** - 了解全局系统设计和数据流
2. **[核心概念](#核心概念)** - 学习领域术语和关键抽象
3. **[开发者指南](./DEVELOPER_GUIDE.md)** - 搭建开发环境
4. **[接口](./INTERFACES.md)** - 探索 108 个 API 端点

### 需要集成

1. **[接口](./INTERFACES.md)** - API 契约和 SSE 流式协议
2. **[架构](./ARCHITECTURE.md)** - 系统边界和请求处理流程

### 首次贡献

1. **[开发者指南](./DEVELOPER_GUIDE.md)** - 搭建和工作流
2. **[常见任务](./DEVELOPER_GUIDE.md#常见任务)** - 分步指南
3. 阅读 `.agent-gates.json` 了解模块关联门禁

---

## 快速参考

### 命令

```bash
bun run dev          # 启动开发服务器 (0.0.0.0:19981)
bun run test         # 运行测试 (293 tests)
bun run build        # 生产构建
bun run lint         # 代码检查
bun run db:push      # 推送 Prisma schema
```

### 重要文件

| 文件 | 目的 |
|------|------|
| `src/lib/hermes.ts` | 核心运行时引擎 |
| `src/lib/llm.ts` | LLM 统一调用层 |
| `src/lib/constraint/index.ts` | 约束引擎 |
| `src/app/page.tsx` | SPA 入口 |
| `prisma/schema.prisma` | 数据库模型定义 |
| `.env.example` | 环境变量模板 |
| `.agent-gates.json` | 开发门禁规则 |
| `src/lib/constants.ts` | 全局常量 |
