# src/lib/ - 核心业务逻辑层

平台的核心引擎层，包含 Hermes 运行时、LLM 调用、约束引擎、工具系统、记忆治理等 49 个模块。

## 结构

```
src/lib/
├── hermes.ts                 # Hermes 运行时核心引擎
├── llm.ts                    # LLM 统一调用层
├── runtime.ts                # CLI 运行时适配器 (7 种)
├── local-runtime.ts          # 记忆与梦境治理
├── constraint/               # 物理约束引擎
│   ├── index.ts              # ConstraintEngine 集成
│   ├── fsm.ts                # 有限状态机
│   ├── hooks.ts              # Hook 拦截器
│   └── detectors.ts          # 9 大行为检测器
├── tools.ts                  # 内置工具系统 (8 工具)
├── knowledge.ts              # 知识库业务逻辑
├── security.ts               # 安全边界
├── tool-guard.ts             # 工具安全规则引擎
├── agent-hooks.ts            # Agent 生命周期 Hook
├── agent-config.ts           # 智能体配置文件管理
├── agent-factory.ts          # 智能体人格生成与结果校验
├── agent-factory-shared.ts   # 人格提示词组装与前端共享建议
├── pi-evolution.ts           # 人格进化引擎
├── scheduler.ts              # 定时任务调度器
├── workflow-engine.ts        # 工作流引擎
├── workspace.ts              # Agent 独立文件系统
├── memory-context.ts         # 记忆上下文构建
├── models.ts                 # 模型定价与工具
├── constants.ts              # 全局常量
├── version.ts                # 版本号管理
├── skills.ts                 # 技能加载
├── skills-catalog.ts         # 技能目录
├── mcp-client.ts             # MCP 协议客户端
├── mcp-catalog.ts            # MCP 服务器目录
├── agents.ts                 # 智能体 CRUD
├── db.ts                     # Prisma 客户端单例
├── auth.ts                   # 认证
├── csrf.ts                   # CSRF 防护
├── crypto.ts                 # AES-256-GCM 加密
├── session-guard.ts          # 会话守护
├── logger.ts                 # 日志
├── metrics.ts                # 指标
├── rate-limit.ts             # 速率限制
├── pagination.ts             # 分页
├── api.ts                    # API 工具
├── api-error.ts              # API 错误处理
├── errors.ts                 # 错误类型
├── utils.ts                  # 通用工具
├── store.ts                  # Zustand 状态
├── chart-theme.ts            # 图表主题
├── openapi.ts                # OpenAPI 生成
├── updater.ts                # 系统更新
├── wizard-config.ts          # 配置向导
├── plugin-market.ts          # 插件市场
├── subagent.ts               # 子智能体
├── task-loop.ts              # 任务循环
├── tenant.ts                 # 多租户
├── rails.ts                  # 安全护栏
├── matrix-proxy.ts           # Matrix 代理
├── cookie-utils.ts           # Cookie 工具
└── mcp-catalog.ts            # MCP 目录
```

## 关键文件

| 文件 | 行数 | 目的 |
|------|------|------|
| `hermes.ts` | 1221 | 核心运行时引擎，流式对话编排 |
| `runtime.ts` | 1123 | 7 种 CLI 运行时适配器 |
| `local-runtime.ts` | 925 | 记忆治理和梦境机制 |
| `llm.ts` | 821 | LLM 流式/非流式统一调用 |
| `tools.ts` | 476 | 8 个内置工具注册和执行 |
| `constraint/detectors.ts` | 464 | 9 大行为检测器 |
| `pi-evolution.ts` | 402 | 人格进化引擎 |
| `constraint/index.ts` | 385 | 约束引擎集成 (FSM+Hook+检测器) |
| `agent-config.ts` | 364 | 智能体配置文件管理 |
| `scheduler.ts` | 348 | 定时任务调度器 |
| `knowledge.ts` | 322 | 知识库 RAG 系统 |
| `workspace.ts` | 275 | Agent 独立文件系统 |
| `tool-guard.ts` | 251 | 工具安全规则引擎 |
| `security.ts` | 240 | Shell 安全/SSRF 防护 |
| `workflow-engine.ts` | 232 | 工作流拓扑编排 |
| `tool-loop-progress.ts` | 47 | 工具循环重复与无进展检测 |

## 依赖

### 本模块依赖
- `db.ts` - Prisma 数据库访问
- `constants.ts` - 全局常量 (FALLBACK_MODEL, TIMEOUT 等)
- `crypto.ts` - AES 加密/解密

### 模块内依赖关系

```
hermes.ts
├── llm.ts (resolveModel, streamChatCompletion)
├── runtime.ts (executeWithRuntime)
├── tools.ts (executeTool, listBuiltinTools)
├── tool-loop-progress.ts (重复调用与结果检测)
├── local-runtime.ts (memory.buildContext)
├── workflow-engine.ts (parseWorkflowMentions, executeWorkflow)
├── knowledge.ts (buildKnowledgeContext)
├── constraint/index.ts (createConstraintEngine)
├── agent-hooks.ts (runHooks)
├── agent-config.ts (initAgentConfigFiles)
├── pi-evolution.ts (piEvolve)
├── workspace.ts (ensureWorkspace)
├── skills.ts (loadSkillsContext)
└── memory-context.ts (extractTasks, scheduleExtraction)

tools.ts
├── workspace.ts (readFile, writeFile, listFiles, deleteFile)
├── tool-guard.ts (getDefaultToolGuard)
├── security.ts (isSSRFSafe, checkCommandSafety)
└── agent-hooks.ts (pre_tool_call)

constraint/index.ts
├── constraint/fsm.ts (StateMachine)
├── constraint/hooks.ts (HookRegistry)
└── constraint/detectors.ts (ALL_DETECTORS)
```

### 依赖本模块的
- `src/app/api/` - API 路由处理器调用 Hermes、知识库、记忆等
- `src/components/` - 前端组件通过 API 间接依赖
- `mini-services/matrix-bridge/` - Matrix 桥接使用 Hermes 运行时

## 规范

### 模型配置
不要硬编码模型 ID。统一使用 `resolveModel()` 或 `FALLBACK_MODEL`。

### 智能体隔离
所有数据查询必须按 `agentId` 过滤。

### 流式完整性
token/thinking 实时 yield，副作用操作在 done 之后异步执行。

### 错误处理
使用特定错误类型 (ApiError, NotFoundError 等)，避免通用 Error。

### 日志
使用 `createNamedLogger('module-name')` 创建命名日志器。

## 添加新模块

### 添加新 lib 模块

1. 在 `src/lib/` 下创建 `[name].ts`
2. 遵循命名约定 (kebab-case)
3. 导出主要函数/类型
4. 在 `tests/[name].test.ts` 中添加测试
5. 更新 `.agent-gates.json` 中的模块关联关系

**检查清单**:
- [ ] 遵循命名约定 (kebab-case)
- [ ] 智能体数据按 agentId 隔离
- [ ] 有对应测试文件
- [ ] 使用命名日志器
- [ ] 更新模块关联文档
