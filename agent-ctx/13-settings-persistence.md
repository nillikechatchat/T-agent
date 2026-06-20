# Task 13 — Settings 视图重构 + 配置持久化 + 厂商 API Key 管理

## Agent
full-stack-developer

## 任务
重写 `/home/z/my-project/src/components/views/settings-view.tsx`，实现：
1. 从 `/api/settings` 加载配置（GET），初始化所有 state
2. 修改后调用 `/api/settings`（PUT）保存
3. 新增"厂商配置"卡片，管理各厂商 API Key + BaseUrl

## 产出文件
- `/home/z/my-project/src/components/views/settings-view.tsx`（~1160 行，导出 `SettingsView`）

## 关键设计

### 状态层
- `values: Record<string, string>` — 所有非敏感字段 + baseUrl 当前值
- `snapshot: { values, apiKeys, baseUrls }` — mount 时服务器返回的快照，用于 dirty 检查 + 重置
- `apiKeyInputs: Record<string, string>` — 用户输入的新 API Key（未保存）
- `apiKeyCleared: Set<string>` — 用户点击"清除"的厂商集合
- `showApiKey: Record<string, boolean>` — 每厂商 API Key 显隐切换
- `providerStatus: Record<string, boolean>` — 来自 /api/settings/providers
- `loading` / `saving`

### 加载流程
- mount 时 `Promise.all([GET /api/settings, GET /api/settings/providers])`
- providers 接口失败时 `.catch(() => null)`，降级为从 settings.configured 推导 fallbackStatus
- 解析 settings 时区分三类：apiKey → apiKeys{configured,masked}；baseUrl → baseUrls + values；普通 → values

### 敏感字段三态保存
- 留空 = `""` = 不修改
- `__CLEAR__` = 清除
- 非空 = 更新
- 前端用 `apiKeyInputs` + `apiKeyCleared` 两个 state 分别追踪"新输入"和"清除"

### dirty 检查
- `useMemo` 计算 `changed: Record<string, string>` 对象
- 非敏感字段：比对 values vs snapshot.values
- API Key：apiKeyCleared.has → `__CLEAR__`；apiKeyInputs 非空 → 新值
- `dirtyCount = Object.keys(changed).length`
- 底部 sticky bar 实时显示"有 X 项未保存修改"

### 6 个卡片
1. 通用设置：主题三按钮（next-themes，点击同时 setTheme + setValue 标记 dirty）+ 默认语言 Select + 默认模型 Select
2. **厂商 API 配置（新增）**：2 列网格 × 6 厂商子卡片（ProviderCard 组件）
   - 厂商名 + 状态徽章（已配置=emerald / 未配置=amber，ZAI 额外"默认可用"）
   - API Key 输入框（password + 显隐切换 + 脱敏占位 + 清除/取消按钮）
   - Base URL 输入框
   - 申请 Key 外链
   - 已配置时显示"测试"按钮（toast 提示"请到对话中测试"）
3. 智能体默认配置：温度 Slider + 系统提示词 Textarea + 自动保存 Switch
4. 数据与检索：抓取频率 Select + 论文检索源 Checkbox 卡片（div role=button 避免水合错误）+ 最大结果数 Slider
5. 通知：3 个 Switch
6. 关于：版本/可用模型数/已配置厂商数/运行环境 + GitHub 链接

### 底部固定操作栏
- `fixed bottom-0` 全宽 backdrop-blur
- 左侧：脉动圆点 + dirty 计数（amber 有修改 / emerald 已保存）
- 右侧：放弃修改（outline）+ 保存设置（emerald 渐变，Loader2 旋转 + "保存中…"）
- dirtyCount=0 或 saving 时按钮 disabled

## 已知后端运行时问题（非本任务范围）
- `/api/settings` 与 `/api/settings/providers` 在当前 dev server 进程中返回 500
- 原因：dev server 进程的 `globalThis.prisma` 缓存了旧 PrismaClient 实例（Setting 模型添加前创建的），未包含 Setting 模型
- schema 已 push 且 Prisma Client 已 regenerate（`node_modules/.prisma/client/index.d.ts` 含 Setting 模型），但需重启 dev server 才能让 globalThis.prisma 重新创建
- 前端已做降级处理：providers 失败时从 settings.configured 推导；settings 失败时显示 toast 错误并回退空 UI

## Lint 结果
- `bun run lint`：0 error / 0 warning

## 复用约定
- `cn` from `@/lib/utils`
- `api<T>` from `@/lib/api`
- `AVAILABLE_MODELS` / `BADGE_STYLES` from `@/lib/models`
- shadcn/ui：Card / Button / Input / Textarea / Label / Switch / Slider / Separator / Badge / Skeleton / Select / Checkbox
- next-themes `useTheme` 管理主题
- sonner `toast` 通知
- lucide-react 图标
- 颜色：emerald/teal 主色，状态 emerald/amber，清除 rose，无 indigo/blue
- 'use client' 组件，中文界面
