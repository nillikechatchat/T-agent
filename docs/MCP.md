# 🔌 MCP 服务器目录

> T-agent v7.1.0 预置 19 个 MCP 服务器，覆盖 5 大分类，对标 SCALE OS MCP 生态

---

## 📊 统计概览

| 状态 | 数量 |
|------|------|
| 🟢 active（稳定） | 17 |
| 🟡 beta（测试） | 2 |
| 总计 | 19 |

---

## 🗄️ 数据存储 (storage) — 4 个

### memory
- **描述**：Memory MCP — 持久化记忆，知识图谱跨会话记忆
- **安装**：`claude mcp add memory -- npx -y @modelcontextprotocol/server-memory`
- **能力**：长期记忆、知识图谱、跨会话上下文
- **人气**：⭐⭐⭐⭐⭐

### filesystem
- **描述**：Filesystem MCP — 安全读写搜索文件
- **安装**：`claude mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/allowed/dir`
- **能力**：文件读写、目录搜索、路径安全
- **人气**：⭐⭐⭐⭐⭐

### supabase
- **描述**：Supabase MCP — 数据库与后端服务
- **安装**：`参照 Supabase 官方 MCP 集成文档安装`
- **能力**：数据库操作、认证、存储
- **人气**：⭐⭐⭐⭐

### postgresql
- **描述**：PostgreSQL MCP — 安全查询与 Schema 探索
- **安装**：`参照 PostgreSQL 官方 MCP 集成文档安装`
- **能力**：SQL 查询、Schema 探索、事务管理
- **人气**：⭐⭐⭐⭐

---

## 🎨 设计开发 (design-dev) — 4 个

### figma
- **描述**：Figma MCP — 设计稿读取、组件信息、设计令牌同步
- **安装**：`参照 Figma 官方 MCP 集成文档安装`
- **能力**：设计稿读取、组件提取、设计令牌同步
- **人气**：⭐⭐⭐⭐

### github
- **描述**：GitHub MCP — 仓库/PR/Issue/Actions 操作
- **安装**：`claude mcp add github -- npx -y @modelcontextprotocol/server-github`
- **能力**：仓库管理、PR/Issue、Actions、代码搜索
- **人气**：⭐⭐⭐⭐⭐

### context7
- **描述**：Context7 MCP — 库文档实时查询
- **安装**：`claude mcp add context7 -- npx -y @upstash/context7-mcp`
- **能力**：库文档查询、版本兼容性、API 参考
- **人气**：⭐⭐⭐⭐

### sequential-thinking
- **描述**：Sequential Thinking MCP — 结构化推理
- **安装**：`claude mcp add sequential-thinking -- npx -y @modelcontextprotocol/server-sequential-thinking`
- **能力**：逐步推理、思维链、问题分解
- **人气**：⭐⭐⭐⭐

---

## 📊 监控通讯 (monitoring) — 4 个

### sentry
- **描述**：Sentry MCP — 错误追踪与监控
- **安装**：`参照 Sentry 官方 MCP 集成文档安装`
- **能力**：错误追踪、性能监控、告警管理
- **人气**：⭐⭐⭐⭐

### slack
- **描述**：Slack MCP — 消息发送与频道管理
- **安装**：`参照 Slack 官方 MCP 集成文档安装`
- **能力**：消息发送、频道管理、文件上传
- **人气**：⭐⭐⭐⭐

### email
- **描述**：Email MCP — 邮件发送与管理（beta）
- **状态**：🟡 beta
- **安装**：`参照 Email MCP 集成文档安装`
- **能力**：邮件发送、收件箱管理、附件处理
- **人气**：⭐⭐⭐

### websocket
- **描述**：WebSocket MCP — 实时通信（beta）
- **状态**：🟡 beta
- **安装**：`参照 WebSocket MCP 集成文档安装`
- **能力**：实时通信、事件订阅、双向消息
- **人气**：⭐⭐⭐

---

## 🔍 搜索智能 (search) — 4 个

### brave-search
- **描述**：Brave Search MCP — 网络搜索
- **安装**：`claude mcp add brave-search -- npx -y @modelcontextprotocol/server-brave-search`
- **能力**：网络搜索、新闻、图片、视频
- **人气**：⭐⭐⭐⭐

### perplexity
- **描述**：Perplexity MCP — AI 搜索
- **安装**：`参照 Perplexity 官方 MCP 集成文档安装`
- **能力**：AI 驱动搜索、答案生成、引用追溯
- **人气**：⭐⭐⭐⭐

### tavily
- **描述**：Tavily MCP — 研究级搜索
- **安装**：`claude mcp add tavily -- npx -y tavily-mcp`
- **能力**：研究级搜索、内容提取、深度分析
- **人气**：⭐⭐⭐⭐

### exa
- **描述**：Exa MCP — 语义搜索（beta）
- **状态**：🟡 beta
- **安装**：`参照 Exa 官方 MCP 集成文档安装`
- **能力**：语义搜索、相似度匹配、内容推荐
- **人气**：⭐⭐⭐

---

## 📋 项目管理 (project-mgmt) — 3 个

### linear
- **描述**：Linear MCP — 项目管理
- **安装**：`参照 Linear 官方 MCP 集成文档安装`
- **能力**：任务管理、迭代规划、进度跟踪
- **人气**：⭐⭐⭐⭐

### notion
- **描述**：Notion MCP — 文档与知识库
- **安装**：`参照 Notion 官方 MCP 集成文档安装`
- **能力**：文档管理、数据库、知识库、页面编辑
- **人气**：⭐⭐⭐⭐⭐

### jira
- **描述**：Jira MCP — 任务跟踪
- **安装**：`参照 Jira 官方 MCP 集成文档安装`
- **能力**：任务跟踪、敏捷看板、报表、工作流
- **人气**：⭐⭐⭐⭐

---

## 📖 使用方式

### 编程式访问

```typescript
import {
  getAllMcpServers,
  getMcpServersByCategory,
  getActiveMcpServers,
  searchMcpServers,
  MCP_STATS
} from '@/lib/mcp-catalog'

// 获取所有 MCP 服务器
const all = getAllMcpServers()

// 按分类筛选
const storage = getMcpServersByCategory('storage')

// 仅获取稳定版
const active = getActiveMcpServers()

// 搜索
const results = searchMcpServers('数据库')

// 统计
console.log(MCP_STATS)
```

### API 访问

```bash
# MCP 服务器管理
GET    /api/mcp/servers          # 列表
POST   /api/mcp/connect          # 连接
POST   /api/mcp/disconnect       # 断开
GET    /api/mcp/tools            # 工具列表
POST   /api/mcp/call             # 调用工具
```

> 注意：`POST /api/mcp/call` 仅限管理员调用（403 拒绝普通用户），
> `args` 必须是不超过 32KB、最多 8 层嵌套的 JSON 对象；普通用户请通过聊天内置工具执行，由工具守卫和审批策略统一管控。

### 支持的 Agent 平台

所有 MCP 服务器均支持以下 14 个平台：

| 平台 | 说明 |
|------|------|
| claude-code | Claude Code CLI |
| codex-cli | OpenAI Codex CLI |
| opencode | OpenCode |
| cursor | Cursor IDE |
| gemini-cli | Gemini CLI |
| openclaw | OpenClaw |
| hermes-agent | Hermes Agent |
| trae | Trae IDE |
| workbuddy | WorkBuddy |
| vscode-copilot | VS Code Copilot |
| qcoder | QCoder |
| tongyi-lingma | 通义灵码 |
| aider | Aider |
| warp | Warp Terminal |

---

## 🤝 贡献新 MCP

详见 [CONTRIBUTING.md](../CONTRIBUTING.md#贡献-mcp-服务器)

---

*Powered by T-agent v7.1.2 · 对标 SCALE OS MCP 生态*
