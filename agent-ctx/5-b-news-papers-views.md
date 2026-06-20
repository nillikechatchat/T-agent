# Task 5-b — News + Papers Views

## 产出文件
- `/home/z/my-project/src/components/views/news-view.tsx` (导出 `NewsView`)
- `/home/z/my-project/src/components/views/papers-view.tsx` (导出 `PapersView`)

## 设计要点
- 沿用 dashboard-view 的设计语言：emerald/teal 渐变 hero + bg-grid 网格背景 + pulse-ring 状态点
- 中文界面、shadcn/ui 组件直接 import (Card/Badge/Button/Input/Skeleton/Tabs)
- 不修改 src/app/page.tsx 或任何路由
- 仅客户端组件 ('use client')
- 不写测试代码

## news-view.tsx 关键功能
- 顶部 hero：标题、状态徽章、最后更新时间（相对时间）、刷新按钮（带 loading spinner）
- 搜索框（实时过滤 title/snippet）
- 分类 tabs：全部/news/release/research/product（带计数）
- 卡片 grid 1 / lg:2，每卡：来源域名 + 分类徽章 + 相对时间 + 标题（新窗口） + 3 行摘要 + 底部 favicon 圆点 + 阅读原文
- 分类徽章配色：news=emerald, release=violet, research=cyan, product=amber
- 自实现 formatRelativeTime(date)
- 加载 skeleton、空状态友好提示

## papers-view.tsx 关键功能
- 顶部 hero：标题、已收藏数徽章、状态徽章、刷新按钮（带 loading spinner）
- 搜索框 + 标签筛选 chips（动态从 paper.tags 提取，带计数）
- 论文卡片（垂直列表，单列）：标题（大字、新窗口） + 作者（灰色） + 摘要（3 行可展开/收起） + 标签徽章 + 来源标识（arXiv 特殊样式）+ 相对时间
- 右侧操作：星标收藏 toggle（useState 纯前端） + 打开链接按钮
- arxiv 来源用 rose 配色 + arXiv 文字标识
- 加载 skeleton、空状态、刷新 loading

## 数据接口
- GET /api/news[?refresh=1] → { articles: NewsArticle[], cached, fetched }
- GET /api/papers[?refresh=1] → { papers: Paper[], cached, fetched }

## lint 结果
- 我负责的两个文件 `bun run lint` 通过 0 error 0 warning
- 项目其它文件存在 1 个既有 error（tasks-view.tsx:244 react-hooks/set-state-in-effect），与本任务无关，未触碰
