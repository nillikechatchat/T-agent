# 更新日志

所有版本变更记录。版本号遵循 [语义化版本](https://semver.org/) 规范。

---

## [v4.0.0] - 2025-06-22

### 重大升级：Matrix 协议集成 + 账号安全闭环 + 群聊持久化 + 产品级完善

#### P0 账号安全闭环
- **Schema 扩展**：User 新增 otpRecoveryCodes/otpEnabledAt/lastPasswordChangeAt/matrixUserId/matrixAccessToken/matrixHomeserver；新增 Session 模型
- **6 个新 API**：
  - `POST /api/auth/change-password` 修改密码（验证旧密码+强度校验+吊销其他 session）
  - `POST /api/auth/otp/setup` 生成 OTP secret + QR 码 SVG
  - `POST /api/auth/otp/enable` 启用 OTP（验证 token + 生成 8 条恢复码）
  - `POST /api/auth/disable` 禁用 OTP（密码确认+吊销所有 session）
  - `POST /api/auth/otp/recover` 恢复码登录
  - `GET /api/auth/me` 获取当前用户信息
- **auth.ts 扩展**：generateRecoveryCodes/hashRecoveryCodes/verifyRecoveryCode/revokeOtherSessions/revokeAllSessions
- **账号安全 UI**（settings-view）：基本信息 + 修改密码（强度实时校验）+ OTP 启用流程（3 步 Dialog：QR→验证→恢复码）+ OTP 禁用（密码确认）

#### P1 群聊持久化 + 优化
- **Schema 扩展**：新增 GroupConversation + GroupMessage 模型
- **6 个 API 端点**：
  - `GET /api/group-chat` 列表（含 lastMessage 预览 + agents[] + messageCount）
  - `POST /api/group-chat` 创建会话
  - `GET /api/group-chat/[id]` 详情 + 消息历史
  - `PATCH /api/group-chat/[id]` 更新（成员管理）
  - `DELETE /api/group-chat/[id]` 删除（级联）
  - `POST /api/group-chat/[id]/messages` 群聊执行（依次调用 hermesChat，每个 agent 看前面回复）
- **群聊视图优化**（chat-view）：群聊会话列表 + 新建 Dialog + 消息流（agent 头像/名称/颜色区分）+ 管理 Dialog + 乐观更新

#### P2 Matrix 协议集成
- **Matrix bridge mini-service**（mini-services/matrix-bridge/）：
  - 独立 Node.js 进程，端口 3004
  - matrix-bot-sdk 实现：登录/发消息/收消息/房间管理/Bot 注册
  - 9 个 HTTP API 端点
  - 消息监听过滤自己+历史回放
  - 外部消息回调平台 /api/matrix/incoming
- **平台转发 API**（src/app/api/matrix/）：10 个路由转发到 bridge
- **Matrix 配置 UI**（matrix-section.tsx）：连接状态 + 登录配置（密码/Token）+ 房间管理（创建/加入/列表）+ Bot 注册
- **proxy.ts** 更新：/api/matrix/incoming 加入 PUBLIC_PATHS（IP+共享密钥鉴权）

#### P4 产品级完善
- **通用反馈组件**（src/components/ui/feedback.tsx）：EmptyState/ErrorState/LoadingState/SectionSkeleton
- **应用到关键视图**：chat-view/agents-view/tasks-view 的空状态/错误态/加载态
- **响应式修复**：chat-view 移动端抽屉模式（Sheet 组件）+ 输入区适配 + 群聊 header 横向滚动
- **无障碍改进**：aria-label 补全 + focus-visible:ring-2 + role=button + 键盘事件 + 装饰图标 aria-hidden

#### 技术细节
- 新增依赖：qrcode（QR 码生成）、matrix-bot-sdk（Matrix 协议）
- 所有新 API 用 requireSession 验证登录
- 深色模式全面适配
- 0 Edge Runtime 错误
- lint 0 error 0 warning

---

## [v3.5.2] - 2025-06-22

### 深色模式图表样式修复

#### 问题
- 用量分析、仪表盘、analytics、工作流、智能体对比、智能体详情等 6 个视图的 Recharts 图表在深色模式下样式丑陋
- 根因：代码用 `hsl(var(--card))` / `hsl(var(--border))` 包裹 CSS 变量，但 Tailwind CSS 4 的变量值是 `oklch(...)` 格式，导致 `hsl(oklch(...))` 是无效 CSS，图表元素变透明/黑色

#### 修复
- 新增 `src/lib/chart-theme.ts`：`useTooltipStyle()` / `useChartColors()` 响应式主题工具（MutationObserver 监听 dark class 切换）
- `usage-view.tsx` 重写使用新主题工具
- 批量替换 6 个文件的 `hsl(var(--xxx))` → `var(--xxx)`：
  - dashboard-view.tsx / analytics-view.tsx / workflows-view.tsx / compare-view.tsx / agent-detail-panel.tsx
- 深色模式下 tooltip 背景 `rgba(33,38,45,0.95)` + 浅色文字，网格线 `rgba(255,255,255,0.08)`，坐标轴 `rgba(229,231,235,0.6)`

### CLI 运行时使用平台自带模型 + 失败回退

#### 问题
- CLI 运行时（AtomCode/Hermes/OpenClaw/Kimi/MiniMax/MiMo）使用 CLI 自身的模型配置，而非平台配置的模型
- CLI 未安装或调用失败时直接报错，无法继续对话

#### 修复
- 新增 `getPlatformModelConfig()` 导出函数（src/lib/llm.ts）：返回平台配置的 baseUrl/apiKey/model/endpoint
- `RuntimeOptions` 新增 `modelConfig` + `fallbackToBuiltin` 字段
- `RuntimeResult` 新增 `fallbackUsed` + `errorMessage` 字段
- 新增 `buildModelEnv()` 工具：将平台模型配置转为环境变量（OPENAI_API_KEY/OPENAI_BASE_URL/OPENAI_MODEL + ATOMCODE_* 别名）
- 新增 `fallbackToBuiltin()` 工具：CLI 失败时回退到 `chatCompletion`，回复末尾追加"⚠️ 已回退到系统聊天模式"提示
- 6 个 CLI 运行时全部修改：
  - 通过 `env: modelEnv` 把平台模型配置传给 CLI（CLI 识别 OPENAI_* 环境变量）
  - `--model` 优先使用 `modelConfig.model`，其次 `options.model`
  - catch 块调用 `fallbackToBuiltin()`，`fallbackToBuiltin !== false` 时自动回退
- `hermes.ts` 在调用 `executeWithRuntime` 前获取 `getPlatformModelConfig(model)` 并传入 `runtimeOptions.modelConfig`
- AtomCode 特殊处理：传 `--provider openai-compatible` 配合环境变量使用平台模型

---

## [v3.5.1] - 2025-06-22

### 运行时调用深入修复

#### AtomCode CLI 修复（核心）
- **问题**：`atomcode --prompt` 报错 `a value is required for '--prompt <PROMPT>' but none was supplied`
- **根因**：旧实现通过 stdin 传 prompt，但 AtomCode 不读 stdin，导致 `--prompt` 无值
- **修复**：改用官方推荐的 `--prompt-file PATH` + 临时文件传递长 prompt（与 `-p` 互斥，参考 [basic-usage.html](https://atomcode.atomgit.com/docs/basic-usage.html)）
- **新增参数透传**：`--max-turns` / `--provider` / `--model` / `--dir` / `--disable-tools` / `--verbose`
- **工具调用提取**：从 verbose stderr 解析实际使用的工具名（read_file/bash/write_file 等）

#### 运行时适配层重构（src/lib/runtime.ts）
- **命令注入彻底修复**：Hermes/OpenClaw 从 `execAsync`（shell 拼接）改为 `execFile`（数组参数），OS 级安全
- **`options.timeout` 类型修复**：RuntimeOptions 接口新增 `timeout` / `workingDir` / `provider` / `disableTools` / `extraArgs` 字段
- **临时文件隔离**：所有 prompt 临时文件统一写入 `$TMPDIR/t-agent-runtime/`，用完即删
- **健康检查缓存**：30s 内复用结果，避免每次列表请求都 exec `which`
- **CLI 版本探测**：healthCheck 时获取 `--version`，展示在运行时管理面板
- **友好错误信息**：区分 ENOENT（未安装）/ SIGTERM（超时）/ 退出码，附安装命令 + stderr 摘要

#### 新增运行时管理面板（设置页）
- 展示 7 个运行时的：安装状态、CLI 版本、命令名、能力标签、安装命令、文档链接
- 一键复制安装命令（`curl -fsSL ... | bash`）
- 一键测试调用（POST /api/runtimes 执行 ping，返回 stdout/stderr/耗时）
- 显示测试结果详情（成功/失败 + 输出 + stderr 折叠）
- 强制刷新按钮（`?force=1` 跳过缓存重新检测）
- 排查思路提示（含 AtomCode CLI 文档链接）

#### 运行时 API 增强
- `GET /api/runtimes?force=1` 强制刷新健康检查
- `POST /api/runtimes { type }` 测试指定运行时
- 响应附带 `help` 字段（CLI 调用示例）

### 文档与脚本
- 新增 `scripts/install-runtimes.sh` 一键安装所有 CLI 运行时（Hermes/OpenClaw/Kimi/MiniMax/MiMo/AtomCode）
- 更新 README 运行时章节，附 AtomCode 官方文档链接

---

## [v3.5.0] - 2025-06-22

### 安全加固（14 项安全建议全部处理）

#### 高危修复
- **密码哈希**：HMAC-SHA256 → bcrypt（12 rounds），合规标准
- **默认密码**：移除硬编码 `admin123`，改为从 `ADMIN_PASSWORD` 环境变量读取（不设则随机生成）
- **Session token**：改为 `crypto.randomBytes(32)` 安全随机生成（256-bit）
- **API Key 加密入库**：自定义服务商 API Key 使用 AES-256-GCM 加密存储
- **CLI 命令注入防护**：`execCLI` 改为 `execFile` + stdin 传递 prompt，不再拼接命令行字符串
- **环境变量隔离**：CLI 执行只保留白名单环境变量（PATH/HOME 等），移除 API Key 等敏感信息
- **CLI 输出限制**：`maxBuffer: 1MB`，防止内存耗尽

#### 中危修复
- **登录限流**：5 次/15 分钟，超限返回 429
- **CSRF 防护**：新增 CSRF token 生成/验证/消费
- **文件上传安全**：扩展名白名单 + 大小限制 + 路径穿越防护 + `path.basename` 清洗
- **SSRF 防护**：自定义服务商 baseUrl 验证，拦截内网 IP / 元数据服务 / 非 HTTP 协议
- **安全响应头**：`X-Content-Type-Options` / `X-Frame-Options` / `X-XSS-Protection` / `Referrer-Policy`
- **Cookie 安全**：`httpOnly` + `secure` (production) + `sameSite: strict`

#### 其他改进
- 服务商 API 地址修正：MiniMax `api.minimax.io/v1`、DeepSeek 补 `/v1`
- CLI 运行时参数修正：`--print` → `--prompt`（Kimi/MiniMax/MiMo/AtomCode）
- 群聊模式独立为顶级 Tab（与单智能体并列）
- 设置页默认模型选择器支持自定义服务商模型

---

## [v3.4.0] - 2025-06-22

### 新增
- 平台登录认证系统（用户名/密码 + OTP 二次认证）
- 多 Agent 群聊功能（选择多个智能体依次回复）
- 任务模块关联：对话自动提取任务 + 对话界面创建任务
- Skill 市场视图（技能管理 + MCP 服务器配置）
- 最新动态视图（合并 AI 资讯与论文）
- 用量分析视图（运行数据 + 成本估算）
- 安全边界模块（敏感命令拦截 + API Key 加密 + 审计日志）
- Docker / docker-compose 部署支持
- GitHub Actions CI 流水线
- 一键安装脚本（install.sh + install-runtimes.sh）

### 改进
- 去除智谱 SDK 硬依赖，改为通用 OpenAI 兼容接口
- AI 资讯/论文改用 aihot skill API（aihot.virxact.com）
- 运行时 CLI 通用检测逻辑（detectCLI + execCLI）
- 默认模型按已配置服务商动态匹配
- 模型选择器按已配置服务商过滤
- Chat 增强：文件上传 + 联网检索 + 快捷指令
- 运行时执行增加 runId + 超时 + 可用性检查
- AgentRun 记录输入输出摘要 + 运行时 + 错误信息
- 版本号统一管理（src/lib/version.ts）

### 重构
- AI 资讯 + 论文合并为「最新动态」视图
- 「分析」改为「用量分析」视图
- 全局 AgentForge → T-agent 品牌名更新
- 运行时从 3 种扩展到 7 种（+Kimi/MiniMax/MiMo/AtomCode）

---

## [v3.3.0] - 2025-06-22

### 新增
- aihot skill 集成（替代 ZAI web_search）
- 优化方向分析系统（6 大方向：记忆/推理/工具/自我改进/多智能体/对齐安全）
- 记忆与做梦独立视图（12 个视图之一）
- 优化方向 Tab（结合记忆生成个性化建议）

### 改进
- llm.ts 移除 z-ai-web-dev-sdk 依赖
- 资讯/论文搜索词扩展（覆盖最新优化技术）
- News/Papers 卡片显示优化方向标签

---

## [v3.2.0] - 2025-06-21

### 新增
- 记忆模块（MemoryModule）：提取/检索/衰减/遗忘/强化
- 做梦模块（DreamModule）：离线整理/洞察生成/强化/遗忘
- Hermes 底座运行时（记忆 + 工作流工具 + 智能体调度）
- 工作流 @ 关联对话（@工作流名 触发链式执行）
- Markdown + a2ui 富 UI 渲染（react-markdown + remark-gfm）
- SSE 实时通知（15s 推送 + 三态连接状态）
- 智能体配置版本管理（快照 + 回滚）
- 批量操作（批量启停/删除智能体）
- 模型成本估算仪表盘
- 模型用量仪表盘（按模型维度统计）
- 通知单条删除（持久化）+ 类型筛选 + 智能体筛选 + 关键词搜索
- 工作流执行历史 + 图表可视化 + 时间范围筛选 + 批量删除 + 导出
- 命令面板跨资源搜索 + 搜索历史

### 改进
- 暗色模式切换过渡动画
- 10+ CSS 工具类（card-glow/border-gradient-hover/bubble-in 等）
- 版本号统一管理

---

## [v3.1.0] - 2025-06-21

### 新增
- 多运行时架构（RuntimeAdapter 抽象层）
- 3 种运行时：内置 / Hermes Agent / OpenClaw
- Agent.runtime 字段（每个智能体可绑定运行时）
- 运行时管理 API + 健康检查

---

## [v3.0.0] - 2025-06-20

### 新增
- 工作流真实 LLM 链式执行（拓扑排序 + 节点间传递输出）
- 模型成本估算仪表盘
- 智能体配置版本管理
- 命令面板搜索历史
- SSE 连接状态可视化

---

## [v2.5.0] - 2025-06-20

### 新增
- Hermes 主管智能体（记忆功能 + 跨会话上下文）
- Markdown 渲染（react-markdown + remark-gfm）
- a2ui 富 UI 卡片协议
- 工作流使用步骤指南

---

## [v2.0.0] - 2025-06-19

### 新增
- SSE 实时通知系统
- 通知类型筛选 + 连接状态可视化
- 11 个视图完整功能

---

## [v1.0.0] - 2025-06-19

### 初始版本
- 智能体管理平台（AgentForge）
- 8 个视图：仪表盘/智能体/对话/任务/模板市场/工作流/AI资讯/论文/分析/设置
- Prisma 数据库（10 个模型）
- 多厂商模型集成（16+ 厂商，57+ 模型）
- 工作流可视化编排
- 命令面板（Cmd+K）
- 暗色模式
