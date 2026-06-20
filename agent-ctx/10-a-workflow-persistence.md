# Task 10-a: Workflow 后端持久化

## 任务
更新 Prisma schema 添加 Workflow/WorkflowNode/WorkflowEdge 模型，创建工作流 CRUD API 路由

## 产出文件
- `/home/z/my-project/prisma/schema.prisma` — 追加 3 个模型 (Workflow / WorkflowNode / WorkflowEdge)
- `/home/z/my-project/src/app/api/workflows/route.ts` — GET + POST
- `/home/z/my-project/src/app/api/workflows/[id]/route.ts` — GET + PATCH + DELETE

## Schema 变更
新增 3 张表：
- **Workflow**: id, name, description, nodes(1:N), edges(1:N), createdAt, updatedAt
- **WorkflowNode**: id, workflowId(FK+Cascade), agentId, agentName, agentType, x, y, config(JSON string)
- **WorkflowEdge**: id, workflowId(FK+Cascade), fromNodeId, toNodeId

## API 接口
| Method | Path | 说明 |
|--------|------|------|
| GET | /api/workflows | 列出所有工作流（含 nodeCount/edgeCount），按 updatedAt desc |
| POST | /api/workflows | 创建工作流（含嵌套 nodes[]/edges[]），返回完整 workflow |
| GET | /api/workflows/[id] | 获取工作流详情（含 nodes + edges） |
| PATCH | /api/workflows/[id] | 更新名称/描述；若含 nodes/edges 则事务中替换（删旧建新） |
| DELETE | /api/workflows/[id] | 删除工作流（Cascade 删除 nodes+edges） |

## 验证结果
- `bun run db:push`: ✅ schema 同步成功
- `bun run lint`: ✅ 0 error 0 warning
