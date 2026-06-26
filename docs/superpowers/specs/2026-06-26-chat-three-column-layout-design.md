# Chat 三栏布局重构设计

## 目标
将 Chat 视图从两栏（智能体下拉+会话列表挤一栏 / 对话区）重构为三栏（智能体列表 / 会话列表 / 对话区），并增强群聊 @mention 识别提示。

## 布局

### 桌面端（≥1280px xl）
```
┌───────────┬────────────────┬──────────────────────────┐
│ AgentList  │ ConversationList│ ChatMain                │
│ 240px      │ 260px           │ 1fr                     │
│            │                 │                         │
│ 智能体卡片  │ [新建会话] 按钮  │ Header（标题+操作）      │
│ 点击切换    │ 会话卡片列表     │ 消息列表                │
│            │                 │ 输入框                  │
│ [+新建]    │                 │                         │
└───────────┴────────────────┴──────────────────────────┘
```

- 左栏：智能体列表（单聊模式）或群聊列表（群聊模式）
- 中栏：当前选中智能体/群聊的历史会话列表，顶部右上角"新建会话"按钮
- 右栏：对话区（Header + 消息 + 输入），不变

### 中等屏（768-1280px lg）
两栏：左栏折叠为顶部水平智能体滚动条 + 会话列表，右栏对话区。

### 移动端（<768px）
单栏 + 两级抽屉：先选智能体（Sheet），再选会话（Sheet），对话区全屏。

## 组件拆分

### 新建 `src/components/chat/agent-list.tsx`
- Props: `agents`, `currentAgentId`, `onAgentChange`, `groupMode`, `groupConversations`, `selectedGroupConvId`, `onSelectGroupConversation`, `onCreateGroup`
- 单聊模式：渲染智能体卡片列表（图标+名称+type标签+选中态）
- 群聊模式：渲染群聊列表（复用 GroupConvCard）
- 底部"新建"按钮（单聊→跳转agents视图，群聊→onCreateGroup）

### 新建 `src/components/chat/conversation-list.tsx`
- Props: `conversations`, `selectedId`, `onSelect`, `onDelete`, `onNew`, `loading`, `currentAgent`, `groupMode`, `groupMessages`
- 顶部：当前智能体/群聊信息条 + 新建会话按钮
- 列表：会话卡片（标题+消息数+时间+删除）

### 修改 `src/components/views/chat-view.tsx`
- 布局从 `lg:grid-cols-[18rem_1fr]` 改为 `xl:grid-cols-[15rem_16rem_1fr] lg:grid-cols-[16rem_1fr]`
- 左栏渲染 AgentList，中栏渲染 ConversationList，右栏保持 ChatMain
- 移动端抽屉逻辑：一级选智能体，二级选会话

### 废弃 `src/components/chat/conversation-sidebar.tsx`
拆分为上述两个新组件后删除（或保留空壳导出避免引用断裂，后续清理）。

## 群聊 @mention 识别增强

### 当前问题
`parseMentions` 只匹配群聊成员，@ 不存在的名字被静默忽略，只给通用引导。

### 修复方案
在 `src/app/api/group-chat/[id]/messages/stream/route.ts` 的 `parseMentions` 后增加"未匹配 @ 名字"检测：
1. 用正则提取消息中所有 `@XXX` 模式
2. 与 `parseMentions` 返回的 matched 集合做差集
3. 差集中的名字 → 返回精确提示"未找到名为 X 的智能体，请检查名称或将其加入群聊"
4. 若有部分匹配成功，仅提示未匹配的部分，不阻断已匹配的回复

## 风险与取舍
- 三栏在 1280px 以下拥挤 → 响应式降级两栏
- 拆分 conversation-sidebar 动现有逻辑 → 保持 props 接口兼容
- 移动端两级抽屉略繁琐 → 但比三栏堆叠清晰

## 验收标准
1. 桌面端三栏布局，智能体列表可点击切换
2. 新建会话按钮在会话列表顶部，位置明显
3. 群聊模式左栏显示群聊列表
4. @ 不存在智能体名有精确提示
5. 移动端可用（抽屉切换）
6. build 通过
