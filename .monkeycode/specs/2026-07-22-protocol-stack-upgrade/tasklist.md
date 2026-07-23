# 需求实施计划：协议栈升级与多模型路由

基于技术改造分析 Phase 1 优先级最高的三个方向：MCP 2026 规范升级、A2A Agent Card 实现、多模型路由。

- [x] 1. 建立协议栈与路由数据模型
  - [x] 1.1 在 `prisma/schema.prisma` 新增 `AgentCard`、`ModelProvider`、`ModelRoute` 和 `AuditLog` 模型，定义 `agentId` 关系、级联删除和复合索引。对应分析"协议栈标准化"和"信任治理层"。
  - [x] 1.2 创建 `src/lib/protocol-stack/types.ts`，定义 Agent Card、Model Provider、Model Route 和审计日志的 TypeScript 接口与常量。对应分析"A2A 协议接入"和"多模型路由"。
  - [x] 1.3 生成 Prisma Client 并验证 schema 编译。
  - [x] 1.4 编写类型契约测试，覆盖 Agent Card 结构验证、Model Provider 配置合法性。验证设计正确性。

- [x] 2. 实现多模型路由引擎
  - [x] 2.1 新增 `src/lib/protocol-stack/provider-registry.ts`，实现 BYOK 多厂商管理，支持 OpenAI、Anthropic、Google、自定义 OpenAI 兼容服务商的 API Key 注册和健康检查。对应分析"多模型路由"。
  - [x] 2.2 新增 `src/lib/protocol-stack/route-engine.ts`，实现按任务类型自动路由模型（轻量任务用便宜模型，复杂任务用强模型），支持 fallback 链。对应分析"多模型路由"。
  - [x] 2.3 新增 `src/lib/protocol-stack/cost-tracker.ts`，实现 Token 消耗和成本追踪，支持按智能体/用户/时间维度聚合。对应分析"多模型路由"。
  - [x] 2.4 将现有 `resolveModel()` 改造为调用路由引擎，保持向后兼容。对应分析"多模型路由"。
  - [x] 2.5 编写路由引擎测试，覆盖 Provider 注册、健康检查、任务类型路由、fallback 链和成本计算。验证需求。

- [x] 3. 检查点 - 确保所有测试通过,如有疑问请询问用户
  - [x] 3.1 运行 Prisma 生成和路由引擎测试，修复实现引入的失败。

- [x] 4. 实现 MCP 2026 规范升级
  - [x] 4.1 新增 `src/lib/protocol-stack/mcp-upgrade.ts`，实现 MCP 异步操作支持（长时间运行的工具调用）。对应分析"MCP 升级至 2026 规范"。
  - [x] 4.2 实现 MCP Server 动态发现（通过 `/.well-known/mcp.json`）。对应分析"MCP 升级至 2026 规范"。
  - [x] 4.3 实现 MCP OAuth 2.1 授权流（替代当前的 API Key 硬编码）。对应分析"MCP 升级至 2026 规范"。
  - [x] 4.4 编写 MCP 升级测试，覆盖异步操作、动态发现和 OAuth 授权。验证需求。

- [x] 5. 实现 A2A Agent Card
  - [x] 5.1 新增 `src/lib/protocol-stack/agent-card.ts`，实现 Agent Card 生成（`/.well-known/agent.json`），暴露 T-agent 智能体的能力、技能和端点。对应分析"A2A 协议接入"。
  - [x] 5.2 新增 `src/app/api/agents/[id]/agent-card/route.ts`，提供 Agent Card 的 HTTP 端点。对应分析"A2A 协议接入"。
  - [x] 5.3 实现 Agent Card 解析和缓存，支持从外部 URL 获取和验证 Agent Card。对应分析"A2A 协议接入"。
  - [x] 5.4 编写 Agent Card 测试，覆盖生成、解析、缓存和验证。验证需求。

- [x] 6. 实现审计日志基础
  - [x] 6.1 新增 `src/lib/protocol-stack/audit-log.ts`，实现操作审计日志记录，支持 Agent 操作、模型调用、工具执行等事件。对应分析"信任治理层"。
  - [x] 6.2 新增审计日志查询 API，支持按时间、智能体、操作类型过滤。对应分析"信任治理层"。
  - [x] 6.3 编写审计日志测试，覆盖记录、查询和 `agentId` 隔离。验证需求。

- [x] 7. 检查点 - 确保所有测试通过,如有疑问请询问用户
  - [x] 7.1 运行类型检查、全量测试和生产构建，修复本功能引入的问题。
  - [x] 7.2 更新 `CHANGELOG.md` 和 `.monkeycode/docs/ARCHITECTURE.md` 中的协议栈和路由模块说明。
