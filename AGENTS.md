# T-agent 开发规范

## 开发门禁

修改代码前必须阅读 `.agent-gates.json` 中的门禁规则。该文件定义了模块关联检查清单，确保每次修改不会破坏已有功能。

### 关键规则

1. **模型配置**：不要硬编码模型 ID，统一用 `resolveModel()` 或 `FALLBACK_MODEL`
2. **智能体隔离**：所有数据查询必须按 `agentId` 隔离
3. **流式完整性**：token/thinking 实时 yield，副作用操作在 done 之后异步执行
4. **模块关联**：修改一个模块时检查关联模块是否需要同步修改
5. **版本号同步**：发版时同步 7 处版本号

### 模块关联图

```
hermes.ts ←→ chat-view.tsx (SSE 事件)
llm.ts ←→ message-content.tsx (thinking/tool_call 渲染)
agent-config.ts ←→ pi-evolution.ts (人格/规则优化)
workspace.ts ←→ workspace-view.tsx (文件树)
models.ts ←→ sidebar.tsx (模型名称)
constants.ts ←→ 全局引用 (FALLBACK_MODEL)
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
