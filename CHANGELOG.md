# T-agent 更新日志

本文件记录 T-agent 平台所有版本的更新内容。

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
