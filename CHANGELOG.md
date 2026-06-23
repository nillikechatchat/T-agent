# T-agent 更新日志

本文件记录 T-agent 平台所有版本的更新内容。

---

## v7.0.0（2026-06-23）🎉 企业级产品里程碑

本次大版本升级聚焦企业级产品能力建设，覆盖 P0-P3 共 16 项子任务，从安全防护、性能优化、可观测性、可扩展性到生态建设全方位升级。T-agent 正式从「智能体管理平台」迈向「企业级智能体管理平台」。

### 🔥 P0 · 核心体验与安全基线

#### P0.1 自动化测试基础设施
- 集成 **Vitest 4.x** 测试框架，配置 `vitest.config.ts`
- 新增 `src/lib/__tests__/` 测试目录，覆盖核心工具函数
- 41 个单元测试全部通过，覆盖版本管理、调度器、分页、缓存、CSRF、速率限制等模块
- 添加 `test`/`test:watch`/`test:coverage` npm scripts

#### P0.2 真流式输出（token-by-token SSE 透传）
- `src/lib/llm.ts` 新增 `streamChatCompletion` async generator
- 分别实现 `streamOpenAICompatible`（OpenAI 兼容厂商）和 `streamAnthropic`（Anthropic 原生 SSE）
- 启用 `stream: true` + `stream_options: { include_usage: true }`，逐帧解析 SSE 并 `yield { type: 'token', content: delta }`
- `src/lib/hermes.ts` 新增 `hermesChatStream` 入口，支持工作流解析 + 系统提示构建 + 真流式透传
- 重写 `src/app/api/conversations/[id]/messages/stream/route.ts`，逐 token `send({ type: 'token', content })`
- 添加 `X-Accel-Buffering: no` header，禁用 Nginx 缓冲，确保实时性

#### P0.3 速率限制 + CSRF 防护
- **速率限制**（`src/lib/rate-limit.ts`）：内存 Map 固定窗口算法，预设 5 种策略（login/otp/api/write/mcp），支持 `rateLimit()` 和 `withRateLimit()` 装饰器
- **CSRF 防护**（`src/lib/csrf.ts`）：Double Submit Cookie 模式，`generateCsrfToken`/`validateCsrf`/`setCsrfCookie`
- **proxy.ts**：Edge Runtime 兼容的 CSRF 校验层，写操作校验 cookie/header 一致性，SSE 端点豁免
- **api.ts**：前端写操作自动从 cookie 读取 CSRF token 并设置 `X-CSRF-Token` header
- **登录/OTP 集成**：登录成功后生成并下发 CSRF token；OTP 端点添加速率限制（5 次/分钟）
- 新增 `/api/auth/csrf` 端点用于获取/刷新 CSRF token

#### P0.4 React Error Boundary + 加载骨架
- `src/components/error-boundary.tsx`：`ErrorBoundary` 类组件（getDerivedStateFromError + componentDidCatch + 降级 UI）+ `ViewErrorBoundary` 包装器
- `src/components/page-skeleton.tsx`：`PageSkeleton`/`CardGridSkeleton`/`ListSkeleton`/`ChatSkeleton` 骨架组件
- `src/app/page.tsx`：外层包裹 `<ErrorBoundary>`，每个视图区域包裹 `<ViewErrorBoundary>`
- 新增 Next.js 约定文件 `src/app/error.tsx`（全局错误页）和 `src/app/loading.tsx`（全局加载页）

### 📊 P1 · 可观测性与性能

#### P1.1 结构化日志 + 请求追踪
- `src/lib/logger.ts`：pino 兼容接口，支持 LogLevel 系统（debug/info/warn/error/fatal）
- **AsyncLocalStorage 请求上下文**：`runWithRequestContext` + `withRequestTracking` 自动注入 requestId
- JSON 格式（生产）+ 彩色格式（开发）双模式输出
- `createNamedLogger(name)` 创建命名 logger，自动携带模块标识
- `scheduler.ts` 全面替换 `console.log/error` 为结构化日志

#### P1.2 健康检查 + 指标采集
- `src/lib/metrics.ts`：`recordRequest`/`getMetrics`/`resetMetrics`/`performHealthCheck`
- 指标包含：请求数、错误数、响应时间分布、内存使用、运行时信息
- 新增 `/api/health` 公开端点（数据库/内存/运行时检查）
- 新增 `/api/metrics` 端点（需登录，返回详细指标）

#### P1.3 LRU 缓存层
- `src/lib/cache.ts`：`LRUCache` 泛型类（TTL + LRU 淘汰 + 命中率统计）
- `cached()` 装饰器：自动缓存函数结果，支持自定义 key 生成
- 预定义缓存实例：`modelListCache`、`providerConfigCache` 等
- `src/lib/llm.ts` 集成：将 `configCache` 替换为 `LRUCache` 实例

#### P1.4 cron 优化 + 分页 API
- **cron 字段跳跃算法**：替代逐分钟扫描，月→日→时→分逐字段跳转，支持 cron 标准 dom/dow OR 匹配
- 安全上限 `MAX_ITERATIONS = 5000`，防止无效 cron 死循环
- `src/lib/pagination.ts`：`parsePagination`/`buildPaginatedResponse`/`paginatedQuery` 统一分页工具
- `src/app/api/tasks/route.ts`：添加可选分页支持（有 page 参数时启用，兼容旧接口）

#### P1.5 拆分 hermes.ts（God Object 重构）
- 将 `src/lib/hermes.ts` 拆分为 3 个模块：
  - `src/lib/workflow-engine.ts`：`parseWorkflowMentions`/`resolveWorkflow`/`executeWorkflow`/`formatWorkflowResult`
  - `src/lib/memory-context.ts`：`buildMemoryContext`/`extractTasksFromReply`/`scheduleMemoryExtraction`
  - `src/lib/hermes.ts`（精简版）：仅保留 `hermesChat`/`hermesChatStream` 入口，从上述模块导入

### 🏗️ P2 · 企业级基础设施

#### P2.1 PostgreSQL 双模式支持
- `src/lib/db.ts` 重写：`getDatabaseProvider()` 通过 `DATABASE_URL` 自动判断 provider
- 新增 `checkDatabaseConnection()`/`closeDatabaseConnection()` 优雅管理
- 导出 `DB_PROVIDER` 供其他模块使用
- 新增 `prisma/schema.postgresql.prisma`：完整 PostgreSQL 版本的 Prisma schema（所有模型）
- 连接池配置：通过 `DATABASE_CONNECTION_LIMIT` 环境变量控制

#### P2.2 CI/CD pipeline
- 新增 `.github/workflows/ci.yml`：三阶段流水线
  - **test**：Vitest 单元测试 + coverage 上传
  - **build**：Next.js 生产构建验证
  - **security**：npm audit + gitleaks 密钥扫描
- 支持 Node.js 20.x / 22.x 矩阵测试

#### P2.3 API 文档（OpenAPI 3.0）
- `src/lib/openapi.ts`：完整 OpenAPI 3.0 规范，包含认证/智能体/对话/任务/系统等路径定义
- 新增 `/api/openapi.json` 端点：返回 OpenAPI JSON
- 新增 `/api/api-docs` 端点：Swagger UI HTML 可视化文档
- proxy.ts 添加 `/api/health`、`/api/api-docs`、`/api/openapi.json` 到 PUBLIC_PATHS

#### P2.4 多租户支持
- `src/lib/tenant.ts`：`TenantContext` + `AsyncLocalStorage` 租户上下文
- `createTenantMiddleware()`：Prisma 中间件，自动为租户作用模型注入 `tenantId`
- `TENANT_SCOPED_MODELS`：Agent/Conversation/Task/Workflow/GroupConversation/Skill/McpServer/ToolGuardRule/TaskLoop
- `extractTenantId()`：从请求 header/cookie/query 提取租户 ID
- `checkTenantQuota()`：租户配额检查（预留接口）
- 新增 `/api/tenant` 端点：返回当前租户信息

### 🌐 P3 · 生态与扩展

#### P3.1 插件市场
- `src/lib/plugin-market.ts`：6 个内置插件定义
  - **skill 类**：web-research（网络研究）、code-review（代码审查）、data-analysis（数据分析）
  - **mcp 类**：filesystem-mcp（文件系统 MCP）
  - **template 类**：customer-service（客服模板）
  - **workflow 类**：research-workflow（研究工作流）
- `getAvailablePlugins`/`searchPlugins`/`installPlugin`/`uninstallPlugin` 完整生命周期
- 新增 `/api/plugins` 端点：GET 列表/搜索，POST 安装/卸载

#### P3.2 WASM 工具沙箱 + 分布式部署
- `src/lib/sandbox.ts`：工具沙箱与权限系统
  - `executeInSandbox()`：子进程隔离执行（`execFile` + timeout + `shell: false` 防注入）
  - `WasmModule` 接口：WASM 沙箱预留接口（未来扩展）
  - `ToolCapability` 类型：network/fs/process/env/clipboard 等细粒度权限
  - `ToolPermissions`/`DEFAULT_TOOL_PERMISSIONS`：默认工具权限表

### 🎯 版本号升级
- `PLATFORM_VERSION`：v6.1.0 → **v7.0.0**
- `PLATFORM_INFO.fullName`：智能体管理平台 → **企业级智能体管理平台**
- `VERSION_HIGHLIGHTS`：新增 9 个企业级能力徽章

### ✅ 质量验证
- 41/41 单元测试全部通过
- Next.js 生产构建成功
- TypeScript 类型检查通过
- ESLint 代码规范检查通过

---

## v6.1.0（2026-06-23）

### 🔒 安全修复（Critical）
- **ToolGuard 未 await 修复**：`tools.ts` 中 `getDefaultToolGuard()` 返回 Promise 但未 await，导致 shell 工具安全检查完全失效。已修复为 `await getDefaultToolGuard()`
- **SSRF 漏洞修复**：`web_fetch` 工具未校验内网地址，攻击者可通过 Agent 访问内网/云元数据。已集成 `isSSRFSafe()` 校验
- **X-Forwarded-For 伪造修复**：`matrix/incoming` 路由信任可伪造的 XFF header，导致鉴权绕过。已移除 XFF 信任，仅信任运行时连接 IP
- **密钥常量时间比较**：Matrix 共享密钥改用 `crypto.timingSafeEqual` 防止时序攻击
- **DATABASE_URL 凭据泄露修复**：从 `SAFE_ENV_KEYS` 白名单移除 DATABASE_URL，补充 Windows 必需变量
- **加密密钥硬编码修复**：生产环境未设置 `ENCRYPTION_KEY` 时抛出致命错误，开发环境警告并使用默认密钥
- **hermes.ts 未定义变量修复**：`executeWorkflow` 中引用未定义的 `name` 变量，改为 `workflow-${workflowId}`

### 🛠️ 高优先级修复（High）
- **parseToolCall 正则增强**：支持嵌套 JSON 和带连字符的工具名（`web-search` 等）
- **RuntimeOptions 类型安全**：正式添加 `agentId` 字段，移除类型断言
- **SafetyRail 误判修复**：仅检测 user 消息，避免误拦截 system 提示和代码讨论
- **TaskCompletionRail 精确匹配**：改为 `^DONE$`/`[TASK DONE]` 等精确模式，避免误终止
- **LLM API 超时控制**：所有 `fetch` 调用添加 60 秒超时（`AbortSignal.timeout`）
- **MCP HTTP 超时控制**：添加 30 秒超时
- **符号链接攻击防护**：workspace 添加 `assertPathWithinWorkspace`，解析 realpath 确保在工作区内
- **approve 动作改为拒绝**：ToolGuard 的 `approve` 动作从"放行+日志"改为"拒绝+提示需人工审批"

### 📊 数据库优化（Medium）
- **Message 索引**：添加 `@@index([conversationId, createdAt])`，加速会话历史查询
- **AgentRun 索引**：添加 `@@index([agentId, createdAt])` 和 `@@index([createdAt])`，加速运行历史查询

### ⚡ 性能优化（Medium）
- **Windows CLI 检测优化**：`detectCLI` 根据 `process.platform` 直接选择 `where`/`which`，避免失败尝试
- **ernie 判断简化**：移除冗余的 `startsWith('ernie-')` 判断

### 🎨 其他改进
- **accessToken 日志泄露修复**：Matrix 注册成功后不再在控制台打印 accessToken
- **版本号升至 v6.1.0**

---

## v6.0.0（2026-06-23）

### 🚀 全阶段闭环 - Agent 平台能力升级

#### 阶段 1：基础能力
- **ReAct 循环**：HermesRuntime 实现 Reason→Act→Observe 迭代（maxTurns 可配，默认 8 轮）
- **流式输出**：SSE 端点 `/api/conversations/[id]/messages/stream`
- **Rails 钩子系统**：SafetyRail/TaskCompletionRail/TokenLimitRail/LoggingRail

#### 阶段 2：扩展能力
- **Skills 系统**：4 个内置技能（deep-research/code-review/creative-writing/task-planning）+ Agent 关联 + 前端管理
- **MCP 客户端**：stdio/http 传输 + 工具发现与调用 + DB 持久化
- **ToolGuard**：4 条默认安全规则 + 通配符匹配 + 审批流

#### 阶段 3：高级能力
- **TaskLoop**：follow_up/steer/abort 任务循环控制
- **子智能体**：createSubagent + 独立工作区 + 异步执行
- **Workspace**：每个 Agent 独立目录 + 路径安全校验

#### 集成
- 9 个内置工具（file/shell/web/memory）
- 前端 AgentPlatformView 综合管理页面（5 个 Tab）
- schema.prisma 新增 6 个模型

---

## v5.0.0（2026-06-23）

### 🔐 登录二次认证修复
- 修复 OTP 登录后 session 无 role 导致权限校验失败
- 统一 cookie 设置（sameSite/maxAge）
- Session 改为 DB 持久化（dev 重启不丢登录态）
- 新增恢复码登录入口

### 👑 Hermes SDK 化
- 改为进程内直接调用 `chatCompletion`，无需外部 CLI
- 其他 5 个 CLI 运行时标识为"开发中"

### 🏠 Matrix 本地服务
- 新建 mini-services/matrix-bridge（端口 3004）
- docker-compose.matrix.yml（Synapse + Bridge）
- 自动登录 API + 前端按钮

### ⏰ 定时任务
- scheduler.ts：单例调度器（60s 间隔）+ cron 解析
- 4 种调度类型：cron/interval/daily/weekly

### 💰 模型价格配置
- DB 模型 ModelPricing + 前端配置 UI
- 价格策略：DB 优先 → 内置价格 × 7.2 → 自定义 provider
- Token 精确记录：AgentRun.inputTokens/outputTokens/cost
