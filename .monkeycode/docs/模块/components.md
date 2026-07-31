# src/components/ - React 组件

前端 UI 组件体系，包含 shadcn/ui 基础组件、应用壳层、聊天引擎、功能视图和设置组件共 67 个文件。

## 结构

```
src/components/
├── ui/                        # shadcn/ui 基础组件 (32 个)
│   ├── button.tsx              # 按钮 (variant/size)
│   ├── input.tsx               # 输入框
│   ├── card.tsx                # 卡片容器
│   ├── dialog.tsx              # 模态对话框
│   ├── dropdown-menu.tsx       # 下拉菜单
│   ├── sidebar.tsx             # 侧边栏 (shadcn)
│   ├── table.tsx               # 表格
│   ├── tabs.tsx                # 标签页
│   ├── select.tsx              # 下拉选择器
│   ├── command.tsx             # 命令面板 (cmdk)
│   ├── chart.tsx               # 图表工具 (Recharts)
│   ├── feedback.tsx            # EmptyState/LoadingState/ErrorState
│   ├── alert-dialog.tsx        # 警告对话框
│   ├── avatar.tsx              # 头像
│   ├── badge.tsx               # 徽章
│   ├── checkbox.tsx            # 复选框
│   ├── collapsible.tsx         # 可折叠面板
│   ├── input-otp.tsx           # OTP 输入
│   ├── label.tsx               # 标签
│   ├── pagination.tsx          # 分页
│   ├── popover.tsx             # 弹出层
│   ├── progress.tsx            # 进度条
│   ├── resizable.tsx           # 可调整大小面板
│   ├── scroll-area.tsx         # 可滚动区域
│   ├── separator.tsx           # 分隔线
│   ├── sheet.tsx               # 侧滑面板
│   ├── skeleton.tsx            # 骨架屏
│   ├── slider.tsx              # 滑块
│   ├── sonner.tsx              # Toast 通知
│   ├── switch.tsx              # 开关切换
│   ├── textarea.tsx            # 多行输入
│   └── tooltip.tsx             # 提示框
│
├── app/                        # 应用壳层 (7 个)
│   ├── shell-layout.tsx        # Shell 布局包装器
│   ├── sidebar.tsx             # 13 视图导航侧边栏
│   ├── header.tsx              # 顶部栏 (标题/搜索/通知)
│   ├── footer.tsx              # 页脚 (版本/状态/能力)
│   ├── notifications-popover.tsx # 通知弹窗 (SSE 轮询)
│   ├── command-palette.tsx     # 命令面板 (Ctrl+K)
│   ├── agent-detail-panel.tsx  # 智能体详情 Sheet
│   └── agent-factory-dialog.tsx # 智能体人格生成与创建向导
│
├── chat/                       # 聊天引擎 (12 个)
│   ├── types.ts                # 共享类型定义
│   ├── constants.tsx           # 图标映射/建议提示词/formatTime
│   ├── agent-list.tsx          # 智能体列表 (左栏)
│   ├── conversation-list.tsx   # 会话列表 (中栏)
│   ├── message-list.tsx        # 消息列表 (右栏主体)
│   ├── message-content.tsx     # Markdown 渲染 + 代码高亮 + thinking
│   ├── message-parts.tsx       # 消息气泡/打字指示器/空状态
│   ├── input-area.tsx          # 输入区包装器
│   ├── chat-input.tsx          # 聊天输入框 (@提及/文件上传/快捷指令)
│   ├── chat-dialogs.tsx        # 对话框集合 (删除/群聊管理)
│   ├── tool-call-panel.tsx     # 工具调用面板
│   └── group-chat-parts.tsx    # 群聊消息子组件
│
├── views/                      # 功能视图 (18 个)
│   ├── dashboard-view.tsx      # 仪表盘
│   ├── agents-view.tsx         # 智能体管理
│   ├── chat-view.tsx           # 对话视图 (SSE 核心)
│   ├── tasks-view.tsx          # 任务编排
│   ├── workflows-view.tsx      # 工作流画布
│   ├── skills-view.tsx         # 技能市场
│   ├── knowledge-view.tsx      # 知识库
│   ├── workspace-view.tsx      # 文件树 + Monaco 编辑器
│   ├── memory-view.tsx         # 记忆浏览 + 梦境管理
│   ├── analytics-view.tsx      # 用量分析
│   ├── feed-view.tsx           # AI 资讯/论文
│   ├── users-view.tsx          # 用户管理
│   ├── settings-view.tsx       # 设置视图容器
│   ├── agent-platform-view.tsx # Agent 平台 (技能/MCP/安全/循环)
│   ├── compare-view.tsx        # 智能体对比
│   ├── usage-view.tsx          # Token 消耗分析
│   ├── runtimes-section.tsx    # 运行时管理
│   └── matrix-section.tsx      # Matrix 配置
│
├── settings/                   # 设置子组件 (3 个)
│   ├── system-update-section.tsx  # 系统更新 (Git 拉取/构建)
│   ├── plugin-market-section.tsx  # 插件市场
│   └── circuit-breaker-section.tsx # 工具熔断面板
│
├── theme-provider.tsx          # 主题提供者
├── chunk-error-handler.tsx     # Chunk 加载错误处理
├── error-boundary.tsx          # React 错误边界
├── page-skeleton.tsx           # 加载骨架屏
└── monaco-editor.tsx           # Monaco 代码编辑器
```

## 关键文件

| 文件 | 目的 |
|------|------|
| `sidebar.tsx` | 13 个导航视图项，分组组织，折叠/展开，移动端响应式 |
| `chat-view.tsx` | SSE 流式事件处理，工具调用展示，@ 提及 |
| `message-content.tsx` | Markdown (GFM) + 代码语法高亮 (15+ 语言) + thinking 面板 + Mermaid |
| `knowledge-view.tsx` | 知识库列表、Monaco Markdown 编辑与默认 GFM 详情渲染 |
| `tasks-view.tsx` | 任务看板、定时配置与所有任务卡片的手动启动状态 |
| `chat-input.tsx` | @ 提及选择器，文件上传，快捷指令栏，联网搜索开关 |
| `shell-layout.tsx` | Sidebar+Header+Footer+CommandPalette+DetailPanel 组合 |
| `agent-detail-panel.tsx` | 运行统计图表，配置详情，历史版本 |
| `compare-view.tsx` | 2-4 智能体并排对比 (雷达图/柱状图/配置表) |

## 依赖

### 本模块依赖
- `@/lib/store.ts` - Zustand 全局状态
- `@/lib/api.ts` - API 请求封装
- `@/lib/constants.ts` - 全局常量
- `@/lib/version.ts` - 版本信息
- `@/lib/models.ts` - 模型名称
- `@/components/ui/` - shadcn/ui 基础组件
- `lucide-react` - 图标库
- `recharts` - 图表库
- `@dnd-kit` - 拖拽
- `react-markdown` - Markdown 渲染
- `@monaco-editor/react` - 代码编辑器

### 依赖本模块的
- `src/app/page.tsx` - SPA 入口，动态加载所有视图
- `src/app/layout.tsx` - 根布局引用 ThemeProvider, SonnerToaster

## 规范

### 组件命名
- PascalCase 文件名
- 默认导出函数组件
- 使用 TypeScript 接口定义 Props

### 样式
- Tailwind CSS utility classes
- `cn()` 工具函数合并类名 (tailwind-merge + clsx)
- 暗色模式通过 `dark:` 前缀 + CSS 变量

### 状态管理
- 全局状态: Zustand store
- 服务端数据: TanStack React Query
- 组件内状态: React useState/useReducer

### 懒加载
所有视图组件通过 `dynamic()` 懒加载，配合 chunk 错误重试：

```typescript
const ChatView = dynamic(() => import('@/components/views/chat-view'), {
  loading: () => <ChatSkeleton />
});
```

## 添加新组件

1. 在对应子目录下创建 `[name].tsx`
2. 使用 PascalCase 命名
3. 定义 TypeScript Props 接口
4. 从 index 导出 (如有)
5. 如视图组件，在 `page.tsx` 中注册 `dynamic()` 导入

**检查清单**:
- [ ] PascalCase 文件名
- [ ] TypeScript Props 类型定义
- [ ] 使用 `cn()` 合并样式
- [ ] 支持暗色模式
- [ ] 遵循现有组件模式
