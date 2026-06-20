# Task 9-b: Workflows View (多智能体工作流编排)

## 任务
开发 `src/components/views/workflows-view.tsx`，导出 `WorkflowsView`，实现可视化多智能体工作流编排画布。

## 工作记录
1. 阅读 `worklog.md` 了解项目背景、约定、设计语言
2. 阅读 `dashboard-view.tsx` 与 `agents-view.tsx` 学习 emerald/teal 渐变 hero、bg-grid、pulse-ring、卡片设计语言
3. 阅读 `lib/agents.ts`（AGENT_TYPES / getAgentTypeInfo / AgentType）、`lib/api.ts`（api 封装）、`lib/store.ts`（ViewKey 已含 workflows）、`app/globals.css`（bg-grid/pulse-ring/text-gradient 已定义）
4. 确认 `page.tsx` 中 workflows 是全高视图（`h-full`，无 padding 包裹）
5. 设计三栏布局：左 w-64（智能体托盘 + 预设）/ 中 flex-1（画布）/ 右 w-72（属性 + 日志）
6. 实现核心功能：
   - 节点拖拽：mousedown 记录起始 → window mousemove 实时更新坐标 → mouseup 结束（避免 lag，position 用 inline style left/top 而非 framer-motion x/y）
   - HTML5 拖拽：左侧智能体卡片 draggable，画布 onDrop 读取 agentId 创建节点
   - 连线模式：点击输出端口进入连接态（sticky 提示条 + 目标输入端口 pulse-ring 高亮）→ 点击目标输入端口完成；ESC 取消
   - SVG 贝塞尔曲线连线：path + 透明宽路径扩大点击区 + 中点 × 删除按钮
   - 选中态：点击节点边框 emerald 高亮，点击空白取消，Delete 键删除节点+关联连线
   - 自动布局：Kahn 拓扑排序 → 分层 → 每层垂直居中
   - 模拟运行：拓扑排序 → 逐节点高亮（emerald ring + pulse-ring + "执行中"标签）→ 日志追加 → 800ms 间隔 → toast 成功
7. 4 个预设工作流（研究→分析→报告 / 需求→编码→审查 / 调研→创意→文案 / 协调器并行分发）
8. 顶部工具栏：可编辑工作流名 + 节点/连线计数 + 自动布局 + 清空 + 运行（loading 态）
9. 右侧面板：选中节点显示属性（温度 Slider / maxTokens Input / 删除按钮）；未选中显示工作流概览 + 类型分布 + 快捷键说明；底部 h-56 运行日志（自动滚动）
10. 移动端响应式：左右面板 `hidden lg:flex`，画布空状态提供预设按钮 + 桌面端体验提示
11. lint 修复：将 ESC/Delete keydown useEffect 移到 `deleteNode` 定义之后，避免 `react-hooks/immutability` 报错（变量先使用后声明）

## 产出
- `/home/z/my-project/src/components/views/workflows-view.tsx`（~1100 行，导出 `WorkflowsView`）

## 设计决策
- 配色严格 emerald/teal 为主色，节点顶部渐变条用各智能体类型的 info.gradient（assistant=emerald/teal, researcher=cyan/blue, coder=violet, analyst=amber, creative=pink, coordinator=teal/green），无 indigo/blue 作为主色
- 沿用 Dashboard 设计语言：bg-grid 画布、pulse-ring 脉动、outline Badge、渐变图标、bg-card/95 半透明节点
- 节点拖拽用 inline style left/top（而非 framer-motion x/y），避免拖拽时动画 lag 跟不上鼠标
- 连线模式视觉反馈三层：源端口 emerald 实心+脉动 / 目标候选端口 pulse-ring / 顶部 sticky 提示条
- 运行高亮用 ring-2 + pulse-ring（CSS 类，非 scale 动画），避免端口坐标偏移
- 删除按钮放在贝塞尔中点，SVG `<g>` pointer-events=auto，外层 SVG pointer-events=none 不阻挡画布交互
- 预设加载后自动调用 computeAutoLayout，保证多分支预设（协调分发）也能整齐排布
- 右侧日志用纯 div + ref scrollIntoView 自动滚动（避免 ScrollArea 与自动滚动冲突）

## Lint 结果
- 本文件 0 error / 0 warning
- 项目整体 0 error / 0 warning（`bun run lint` 全绿）
