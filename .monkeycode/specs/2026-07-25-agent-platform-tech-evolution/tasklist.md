# 需求实施计划：MCP v2 深度集成（Phase 1a）

- [ ] 1. MCP v2 类型定义与核心接口
  - 在 `src/lib/mcp-v2/types.ts` 中定义 `McpV2ClientOptions`、`McpTool`、`McpToolResult`、`ServerCapabilities`、`RegistryEntry` 等类型
  - 定义 `McpTransport` 联合类型（支持 `stdio`、`streamable-http`、`sse`）
  - 定义 JSON-RPC 2.0 请求/响应/通知的类型
  - 参考 requirements.md 需求 1，design.md 组件 1.2

- [ ] 2. MCP v2 客户端核心
  - [ ] 2.1 实现 `McpV2Client` 类（`src/lib/mcp-v2/client.ts`）
    - 实现 `connect()` 方法：支持 stdio（spawn 子进程）和 streamable-http（POST /message）两种传输
    - 实现 `listTools()` 方法：获取服务器工具列表
    - 实现 `callTool()` 方法：返回 `AsyncGenerator<McpToolResult>` 支持流式 yield
    - 实现 `listResources()` 和 `readResource()` 方法
    - 实现 `disconnect()` 方法：关闭连接并清理资源
    - requestTimeout 超时保护（默认 TIMEOUT.MCP）
  - [ ] 2.2 实现 Streamable HTTP 传输层
    - 支持 POST /message 端点，请求和响应均为 JSON-RPC 2.0 格式
    - 解析 SSE text/event-stream 响应中的 progress 通知和最终结果
    - 处理连接断开的自动重试（3 次指数退避）
  - [ ] 2.3 实现 stdio 传输层
    - spawn 子进程，stdin/stdout 按行读写 JSON-RPC 消息
    - stderr 收集为日志输出
    - 处理子进程异常退出与重启
  - 参考 requirements.md 需求 1（1.1, 1.2, 1.5），design.md 组件 1.2

- [ ]* 2.4 为 McpV2Client 编写单元测试
  - mock streamable-http 端点和 stdio 子进程
  - 测试连接成功/失败/超时场景
  - 测试工具列表获取和工具调用流式结果

- [ ] 3. MCP 工具适配器
  - [ ] 3.1 实现 `adaptMcpTool()` 函数（`src/lib/mcp-v2/tool-adapter.ts`）
    - 将 `McpTool.inputSchema` 转换为 `ToolDefinition.parameters` 格式（JSON Schema 兼容）
    - 创建的 `BuiltinTool.execute` 聚合流式 `callTool` 结果为完整字符串
  - [ ] 3.2 实现 `loadMcpToolsForAgent()` 函数
    - 从 DB 查询 agentId 关联的已连接 MCP 服务器
    - 对每个服务器调用 `listTools()` 并（可选缓存）
    - 通过 `adaptMcpTool()` 转换每个工具为 `BuiltinTool`
    - 返回 `BuiltinTool[]` 数组
  - 参考 requirements.md 需求 1（1.4），design.md 组件 1.2, 1.3

- [ ]* 3.3 为 MCP 工具适配器编写单元测试
  - 测试 JSON Schema 到 ToolDefinition parameters 的转换
  - 测试流式结果聚合为字符串

- [ ] 4. 集成到工具系统
  - [ ] 4.1 修改 `tools.ts` 的 `getToolsForAgent()` 函数
    - 调用 `loadMcpToolsForAgent(agentId)` 获取 MCP 工具
    - 合并内置工具和 MCP 工具返回统一列表
    - 每个 MCP 工具标记 `source: 'mcp'` 用于流式路径区分
  - [ ] 4.2 扩展 `BuiltinTool` 接口添加 `source` 和 `serverId` 字段
    - `source: 'builtin' | 'mcp'` 区分工具来源
    - `serverId?: string` 标记 MCP 工具所属服务器
  - 参考 requirements.md 需求 1（1.4），design.md 组件 1.3

- [ ] 5. 检查点 - 确保现有测试通过且新代码可编译
  - 运行 `npx tsc --noEmit` 确认无类型错误
  - 运行 `npm test` 确认 249 个已有测试全部通过
  - 如有疑问请询问用户

- [ ] 6. Hermes 引擎流式集成
  - [ ] 6.1 修改 `hermes.ts` 工具调用循环，支持 MCP 流式 yield
    - 在工具调用执行前判断 `tool.source === 'mcp'`
    - MCP 工具：通过 `for await (const chunk of client.callTool())` 逐步 yield `tool_progress` 事件
    - 内置工具：保持原有 `await tool.execute()` 逻辑
    - 统一 yield `tool_result` 事件（完整结果）
  - [ ] 6.2 更新 SSE 事件类型，新增 `tool_progress` 类型
    - 前端 `chat-view.tsx` 已支持 SSE 事件解析，确保 `tool_progress` 事件可被渲染
  - 参考 requirements.md 需求 1（1.2），design.md 组件 1.3

- [ ] 7. McpServer 模型升级
  - [ ] 7.1 更新 `prisma/schema.prisma` 中 McpServer 模型
    - 新增 `registryId`、`registryUrl`、`version`、`autoUpdate`、`streamEnabled`、`healthStatus`、`lastHealthCheck` 字段
  - [ ] 7.2 生成 Prisma 迁移
    - 运行 `npx prisma migrate dev --name mcp-server-v2-fields`
  - 参考 design.md 数据模型变更 1.4

- [ ] 8. MCP Registry 发现客户端
  - [ ] 8.1 实现 `McpRegistryClient` 类（`src/lib/mcp-v2/registry.ts`）
    - `search(query)` 方法：从 MCP Registry API 搜索可安装服务器
    - `getServerDetail(id)` 方法：获取服务器详情
    - `install(entry)` 方法：安装服务器到本地 DB
    - `checkUpdates(serverId)` 方法：检查版本更新
  - [ ] 8.2 创建 `GET /api/mcp/registry/search` API 端点
    - 支持 `?q=` 和 `?category=` 参数
    - 代理调用 MCP Registry API 或返回预置目录数据
  - 参考 requirements.md 需求 1（1.3），design.md 组件 1.2

- [ ]* 8.3 为 McpRegistryClient 编写单元测试
  - mock Registry API 响应
  - 测试搜索/详情/安装/更新检查

- [ ] 9. MCP API 路由升级
  - [ ] 9.1 更新 `POST /api/mcp/connect` 路由
    - 支持 `streamable-http` 传输类型的连接参数（url）
    - 连接成功后自动调用 `listTools()` 并缓存到 DB 的 tools 字段
  - [ ] 9.2 更新 `POST /api/mcp/call` 路由
    - 返回 SSE 流式响应（`text/event-stream`），逐块推送工具调用进度
  - [ ] 9.3 新增 `GET /api/mcp/health` 端点
    - 检查所有已连接服务器的健康状态
    - 返回 `{ healthy: number, degraded: number, unhealthy: number }` 摘要
  - 参考 design.md 组件 1.2, 1.3

- [ ] 10. 检查点 - 集成测试
  - 运行 `npm test` 确认 249 个已有测试全部通过
  - 确认 MCP 工具可以与内置工具在同一对话中被 Agent 调用
  - 如有疑问请询问用户
