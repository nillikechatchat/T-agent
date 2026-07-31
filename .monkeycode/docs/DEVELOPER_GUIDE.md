# T-agent 开发者指南

## 项目目的

T-agent 是 AI 智能体管理平台，提供多智能体对话、工作流编排、记忆治理、知识库、MCP 协议集成等核心能力。它在 AI 工具链中担任智能体运行时和协作中枢的角色。

**核心职责**:
- 管理智能体的创建、配置、版本和生命周期
- 提供统一的 LLM 调用编排和流式对话能力
- 实现物理级行为约束和工具安全控制
- 支持智能体自我进化（人格优化）和联邦通信（Matrix）

**相关系统**:
- 外部 LLM API（OpenAI 兼容的自定义服务商）
- Matrix 协议网络（去中心化群聊）
- MCP 服务器生态（模型上下文协议工具）

## 环境搭建

### 前置条件

- Node.js >= 18
- npm 或 bun（推荐 bun 作为包管理器）
- Git

### 安装

```bash
# 克隆仓库
git clone <repo-url>
cd <repo-name>

# 拉取 submodules (如有)
git submodule update --init --recursive --depth 1

# 安装依赖
bun install

# 配置环境
cp .env.example .env
```

### 环境变量

| 变量 | 必需 | 描述 | 示例 |
|------|------|------|------|
| `DATABASE_URL` | 是 | SQLite 数据库文件路径 | `file:./db/custom.db` |
| `ADMIN_PASSWORD` | 否 | 初始管理员密码（不设则随机生成） | `your-secure-password` |
| `ENCRYPTION_KEY` | 是 | API Key 加密密钥（AES-256-GCM） | `change-this-to-a-random-secret` |
| `ZAI_API_KEY` | 否 | 智谱 GLM API Key | `xxx` |
| `MATRIX_INCOMING_SECRET` | 否 | Matrix webhook 鉴权密钥 | `t-agent-bridge-secret` |
| `MATRIX_HOMESERVER` | 否 | Matrix 服务器地址 | `http://localhost:8008` |
| `MATRIX_BRIDGE_URL` | 否 | Matrix 桥接服务 URL | `http://localhost:3004` |
| `MATRIX_ACCESS_TOKEN` | 否 | Matrix 预置访问令牌 | `xxx` |

### 运行

```bash
# 开发服务器
bun run dev

# 生产构建
bun run build

# 生产启动
bun run start

# 运行测试
bun run test

# 数据库操作
bun run db:generate    # 生成 Prisma 客户端
bun run db:push        # 推送 schema 到数据库
bun run db:migrate     # 创建迁移
bun run db:reset       # 重置数据库
```

开发服务器默认监听 `0.0.0.0:19981`，日志输出到 `dev.log`。

## 开发工作流

### 代码质量工具

| 工具 | 命令 | 目的 |
|------|------|------|
| TypeScript | `npx tsc --noEmit` | 类型检查 |
| ESLint | `bun run lint` | 代码检查 |
| Vitest | `bun run test` | 单元测试 (293 测试) |
| Vitest Coverage | `bun run test:coverage` | 测试覆盖率 |

### 门禁检查

开发前必须阅读 `.agent-gates.json`，确认修改涉及的模块关联关系：

- `hermes.ts` ↔ `chat-view.tsx` (SSE 事件)
- `llm.ts` ↔ `message-content.tsx` (thinking/tool_call 渲染)
- `agent-config.ts` ↔ `pi-evolution.ts` (人格/规则优化)
- `workspace.ts` ↔ `workspace-view.tsx` (文件树)
- `models.ts` ↔ `sidebar.tsx` (模型名称)
- `constants.ts` ↔ 全局引用 (FALLBACK_MODEL)

### 版本号同步

发版时需要同步 7 处版本号：
1. `package.json` - `version` 字段
2. `src/lib/constants.ts` - `APP_VERSION`
3. `src/lib/version.ts` - `PLATFORM_VERSION`
4. `README.md` - 版本徽章
5. `ARCHITECTURE.md` - 顶部和底部两处引用
6. `CONTRIBUTING.md`
7. `CHANGELOG.md`

### Git 工作流

- 提交前确保 `bun run lint` 和 `bun run test` 通过
- 代码变动必须同步更新 CHANGELOG.md 和相关文档
- 远程平台通过 `npm install && npm run build` 自动更新

## 常见任务

### 添加新 API 端点

**需修改的文件**:
1. `src/app/api/[domain]/route.ts` - 添加路由处理器
2. `src/lib/[domain].ts` - 添加业务逻辑 (如需要)
3. `tests/[domain].test.ts` - 添加测试

**步骤**:
1. 创建 `src/app/api/[domain]/route.ts`
2. 导出对应的 HTTP 方法处理函数 (GET/POST/PATCH/DELETE)
3. 添加 `export const dynamic = 'force-dynamic'`
4. 添加 `maxDuration` 配置
5. 使用 `requireSession()` 进行认证 (非公开端点)
6. 编写测试
7. 更新本指南中的 API 端点列表

### 添加新智能体类型/模板

**需修改的文件**:
1. `src/components/chat/constants.tsx` - 添加 `TYPE_ICON_MAP` 条目和建议提示词
2. `src/app/api/agents/route.ts` - 在自动初始化列表中添加模板

**步骤**:
1. 在 `constants.tsx` 中定义新类型图标和颜色
2. 在 `agents/route.ts` 的 `initAgents()` 中添加新模板
3. 更新 `SUGGESTIONS` 中的提示词建议

### 扩展智能体设计工厂

工厂服务端逻辑位于 `src/lib/agent-factory.ts`，浏览器可安全导入的类型、建议和系统提示词组装函数位于 `src/lib/agent-factory-shared.ts`。新增设计字段时同步更新这两个模块、`/api/agent-factory` 的响应契约、`agent-factory-dialog.tsx` 的预览，以及 `tests/agent-factory.test.ts`。

### 添加新约束检测器

**需修改的文件**:
1. `src/lib/constraint/detectors.ts` - 实现检测函数
2. `src/lib/constraint/index.ts` - 注册到 `ALL_DETECTORS` 数组

**步骤**:
1. 实现 `detectXxx(history, state, extra?)` 函数，返回 `DetectionResult | null`
2. 设置合适的 `severity` 和 `details`
3. 添加到 `ALL_DETECTORS` 数组
4. 在 `tests/constraint.test.ts` 中添加测试用例

### 添加新内置工具

**需修改的文件**:
1. `src/lib/tools.ts` - 定义工具并注册

**步骤**:
1. 定义 `ToolDefinition` (name, description, parameters, category)
2. 实现 `execute(args, context)` 函数
3. 调用 `registerBuiltinTool(definition, execute)`
4. 在工具执行中添加安全检查 (SSRF/命令注入/路径穿越)
5. 在 `tests/tools.test.ts` 中添加测试

### 添加新 Prisma 模型

**需修改的文件**:
1. `prisma/schema.prisma` - 添加模型定义和关系
2. `tests/setup.ts` - 在 mock 中添加新模型
3. 相关 API 路由和 lib 模块

**步骤**:
1. 在 schema 中定义模型、字段和关系
2. 运行 `bun run db:generate`
3. 如需迁移则运行 `bun run db:migrate`
4. 在 `tests/setup.ts` 的 `vi.mock('@/lib/db')` 中添加新模型的 mock
5. 实现对应的 API 和业务逻辑

### 修复 Bug

**流程**:
1. 编写复现 bug 的失败测试
2. 定位根因（检查模块关联关系）
3. 最小改动修复
4. 验证测试通过 + 运行全量测试
5. 检查关联模块是否受影响
6. 更新 CHANGELOG.md

## 编码规范

### 文件组织
- 每个文件一个主要职责
- API 路由: `src/app/api/[domain]/route.ts`
- 业务逻辑: `src/lib/[domain].ts`
- 组件: `src/components/[category]/[name].tsx`
- 测试: `tests/[name].test.ts`

### 命名

| 类型 | 约定 | 示例 |
|------|------|------|
| 文件 | kebab-case | `agent-config.ts` |
| 类 | PascalCase | `ConstraintEngine` |
| 函数 | camelCase | `buildKnowledgeContext` |
| 常量 | SCREAMING_SNAKE | `REPEATED_OBSERVATION_LIMIT` |
| React 组件 | PascalCase | `ChatView` |
| 接口/类型 | PascalCase | `StreamSnapshot` |

### 模型配置

不要硬编码模型 ID。统一使用 `resolveModel()` 或 `FALLBACK_MODEL` 常量。

### 智能体隔离

所有数据查询必须按 `agentId` 隔离，确保智能体之间数据不会泄漏。面向用户的 Agent 资源路由须通过 `requireAgentAccess()` 验证 Session 与 Agent `createdBy` 的访问关系。

### 错误处理

```typescript
// 推荐：特定错误类型
throw new ApiError('Agent not found', 404);

// 避免：通用错误
throw new Error('Something went wrong');
```

### 日志

```typescript
import { createNamedLogger } from '@/lib/logger';

const logger = createNamedLogger('hermes');

logger.info('Agent run started', { agentId, conversationId });
logger.warn('Tool execution failed', { toolName, error: err.message });
logger.error('LLM call timeout', { model, timeout: TIMEOUT.LLM_STREAM });
```

### 流式完整性

token/thinking 事件实时 yield，副作用操作（保存消息、更新统计、经验沉淀）在 done 之后异步执行。

### 测试

- 测试文件: `tests/[name].test.ts`
- 使用 `describe`/`it`/`expect` 模式
- 数据库通过 `tests/setup.ts` 全量 mock
- 测试名: "should [预期行为] when [条件]"
- 追踪上下文和遥测事件改动需覆盖 `traceparent` 有效性、512 字符边界、语义属性映射和敏感字段摘要。
- 导出队列、采样策略或 SLO 改动需覆盖批次上限、五次退避、死信、异常事件优先级、用户可见范围与敏感筛选拒绝。
- 测试夹具的可选字段应通过显式类型声明表达，保证 `npx tsc --noEmit` 覆盖断言使用的全部字段。

## 开发代理配置

开发环境下，前端开发服务器需要配置反向代理将 `/api` 请求转发到后端：

```javascript
// next.config.mjs
allowedDevOrigins: ['.monkeycode-ai.online']
```

生产环境通过 `allowedDevOrigins` 白名单控制跨域访问。
