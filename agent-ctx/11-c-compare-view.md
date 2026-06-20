# Task ID: 11-c — 智能体对比视图 (compare-view.tsx)

## Agent
full-stack-developer (子 Agent)

## 任务
开发 `src/components/views/compare-view.tsx`，导出 `CompareView` —— 多智能体能力横向对比视图。

## 完成情况
- ✅ 顶部 Hero：标题"智能体 对比"+ 副标题，"已选 X/4"卡片 + "清空选择"按钮
- ✅ 智能体选择器：搜索 + 卡片式多选（最多 4 个），选中态 emerald 边框 + 勾选标记 + 彩色序号徽章
- ✅ 空状态：列表空 → "去创建"；<2 个 → "请至少选择 2 个智能体进行对比"
- ✅ 加载状态：列表 skeleton + 卡片 stats skeleton
- ✅ 对比卡片并排（1/2/4 列响应式）：渐变色条 + 头像 + 名称 + 状态点 + 类型徽章 + 描述 + 9 项指标（含成功率进度条）+ capabilities 标签 + 对话/详情按钮
- ✅ 能力雷达图（RadarChart）：6 维归一化 0-100，4 色循环（emerald/cyan/violet/amber），含 Legend + Tooltip
- ✅ 配置对比表（Table）：9 行配置项，成功率/运行次数/创建时间 行有"最佳值"emerald 高亮
- ✅ 成功率柱状图（BarChart vertical）：emerald 渐变 + 数值标签
- ✅ 数据获取：mount 时 GET /api/agents；selectedIds 变化时 Promise.all 并发 GET /api/agents/[id]/stats，用 statsCache 缓存避免重复请求

## 产出文件
- `/home/z/my-project/src/components/views/compare-view.tsx`（约 700 行，导出 CompareView）

## 关键设计决策
- 沿用 Dashboard 的 emerald/teal 渐变 hero + bg-grid 保持视觉一致
- 选择器卡片用彩色序号徽章直观反映雷达图/柱状图/表头的颜色映射
- 成功率颜色阈值：≥90 emerald、≥70 amber、<70 rose；进度条同样按阈值切换
- 雷达图归一化严格按任务给定算法实现
- 配置表"最佳值"判定：成功率最高、运行次数最高、创建时间最早为最佳；其他行不标最佳避免误导
- stats 缓存按需清理：切换 selectedIds 时只保留当前选中范围内的缓存

## Lint 结果
- `bun run lint`：0 error / 0 warning（首次有 1 个 unused eslint-disable warning，已移除）

## 复用工具
- `cn` from `@/lib/utils`
- `api<T>` from `@/lib/api`
- `useAppStore` from `@/lib/store`（setView/setSelectedAgentId/setDetailAgentId）
- `getAgentTypeInfo` / `AGENT_TYPES` from `@/lib/agents`
- shadcn/ui：Card, Button, Badge, Input, Progress, Skeleton, Table
- Recharts：RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, BarChart, Bar, Cell, XAxis, YAxis, ResponsiveContainer, Tooltip as RTooltip, Legend, LabelList
