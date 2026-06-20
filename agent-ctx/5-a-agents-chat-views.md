# Task 5-a · Agents + Chat Views

## 产出文件
- `/home/z/my-project/src/components/views/agents-view.tsx` — 导出 `AgentsView` + `TYPE_ICON_MAP`
- `/home/z/my-project/src/components/views/chat-view.tsx` — 导出 `ChatView`

## 关键功能点

### AgentsView
- 顶部标题 + "新建智能体"按钮 + 7 个筛选标签（全部 + 6 类型，带计数）
- 卡片网格（grid-cols-1 / md:2 / lg:3），每张卡片：
  - 渐变头像（`info.gradient`）+ 类型图标 + 状态脉动点（active=emerald 脉动 / paused=amber / training=cyan pulse）
  - 名称 + 类型徽章 + 描述
  - capabilities 小徽章
  - 三宫格统计（运行次数 / 成功率 / 温度）+ 成功率进度条
  - 关联计数（会话 / 任务 / 状态）
  - 4 个操作按钮：对话（跳 chat + setSelectedAgentId）、编辑、启停、删除
- 新建/编辑复用同一 Dialog：name, description, type(select), temperature(slider 0-2 step 0.05 带刻度提示), capabilities(实时徽章预览), tags, systemPrompt(textarea，切换类型若为默认值则同步切换，提供"重置为默认"按钮)，ScrollArea 包裹避免溢出
- AlertDialog 删除确认，sonner toast 反馈，Skeleton 加载态，友好空状态

### ChatView
- `grid-cols-[18rem_1fr]` 双栏，整体 `h-[calc(100vh-9rem)]` 内部独立滚动
- 左侧：智能体 Select + "新建会话"按钮 + 滚动会话列表（标题、消息数、相对时间、hover 删除、当前选中 emerald 高亮）
- 右侧：header（智能体信息 + 删除）+ 消息滚动区 + 底部输入栏（Textarea + 清空 + 发送，Enter 发送 / Shift+Enter 换行，字数统计）
- 消息气泡：用户靠右 emerald 渐变气泡，助手靠左 muted 气泡，Avatar 头像 + 名称 + 相对时间，`whitespace-pre-wrap` 支持换行
- 三种空状态：未选会话 EmptyChat（大头像 + 欢迎语 + 建议提示词卡片）、会话无消息 EmptyMessages（3 列建议卡片）、无智能体居中提示
- 发送：乐观更新追加用户消息 → POST → 替换为真实 userMessage + assistantMessage；失败回滚 + toast
- TypingIndicator 三 emerald 跳动点；messagesEndRef 自动滚动到底部
- 全程 useAppStore 管理 selectedAgentId / selectedConversationId

## 数据契约（已对齐 API）
- `GET /api/agents` → `{ agents: Agent[] }`，Agent 含 `_count.tasks` / `_count.conversations`
- `POST /api/agents` / `PATCH|DELETE /api/agents/[id]`
- `GET /api/conversations?agentId=` → `{ conversations: (含 agent, _count.messages) }`
- `POST /api/conversations { agentId }` → `{ conversation }`
- `GET /api/conversations/[id]` → `{ conversation: { ...agent, messages } }`
- `POST /api/conversations/[id]/messages { content }` → `{ userMessage, assistantMessage }`
- `DELETE /api/conversations/[id]`

## 设计语言一致性
- 配色：emerald/teal 主色，渐变取自 `getAgentTypeInfo(type).gradient`
- 复用 Dashboard 的 `bg-card/50` 半透明卡片、`pulse-ring` 脉动、`outline` Badge、`text-emerald-600 dark:text-emerald-400` 强调
- 状态点颜色：active=emerald, paused=amber, training=cyan
- 中文界面，中文注释

## Lint 结果
- 本任务两个文件：**0 error / 0 warning**（已用 `npx eslint` 单独验证）
- 项目内剩余 1 error 在 `tasks-view.tsx:244`，属于其他子 Agent 任务范围，未触碰

## 给后续 Agent 的提示
- `TYPE_ICON_MAP` 已从 `agents-view.tsx` 导出，其他视图如需类型图标可直接复用
- 聊天视图整体高度基于 `calc(100vh-9rem)`（header 高约 4rem + footer 高约 3rem + 容器 padding），若 sidebar/header/footer 高度变化需要同步调整
- 状态点颜色映射在 `StatusDot` 组件内，如需全局复用可抽取到 `@/lib/agents`
