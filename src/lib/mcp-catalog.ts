// ====================================================
// MCP 服务器目录模块
// 预置 19 个常用 MCP 服务器定义，借鉴 SCALE OS 的 MCP 生态
// 覆盖五大类别：数据存储 / 设计开发 / 监控通讯 / 搜索智能 / 项目管理
// 提供目录浏览、分类筛选、关键词搜索与统计能力
// ====================================================

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** MCP 服务器分类 */
export type McpCategory = 'storage' | 'design-dev' | 'monitoring' | 'search' | 'project-mgmt'

/** MCP 服务器定义 */
export interface McpServerDefinition {
  /** 唯一标识 */
  id: string
  /** 服务器名称（英文短名） */
  name: string
  /** 展示名称（中文） */
  displayName: string
  /** 中文描述 */
  description: string
  /** 所属分类 */
  category: McpCategory
  /** 状态：active 正式可用 / beta 测试中 / planned 规划中 */
  status: 'active' | 'beta' | 'planned'
  /** 安装命令 */
  installCommand: string
  /** 支持的 Agent 平台列表 */
  supportedAgents: string[]
  /** 能力标签 */
  capabilities: string[]
  /** 人气值（0-100） */
  popularity?: number
  /** 官方链接 */
  officialUrl?: string
  /** 配置示例 */
  configExample?: string
}

// ----------------------------------------------------
// 统一支持的 Agent 平台列表
// ----------------------------------------------------

/** 所有 MCP 服务器默认支持的 Agent 平台 */
const SUPPORTED_AGENTS: string[] = [
  'claude-code',
  'codex-cli',
  'opencode',
  'cursor',
  'gemini-cli',
  'openclaw',
  'hermes-agent',
  'trae',
  'workbuddy',
  'vscode-copilot',
  'qcoder',
  'tongyi-lingma',
  'aider',
  'warp',
]

// ----------------------------------------------------
// 预置 MCP 服务器定义（19 个）
// ----------------------------------------------------

const MCP_SERVERS: McpServerDefinition[] = [
  // ============== 数据存储 (storage) - 4 个 ==============

  {
    id: 'memory',
    name: 'memory',
    displayName: 'Memory MCP',
    description: '持久化记忆服务器，基于知识图谱实现跨会话记忆能力，让 Agent 记住用户偏好与历史上下文',
    category: 'storage',
    status: 'active',
    installCommand: 'claude mcp add memory -- npx -y @modelcontextprotocol/server-memory',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['memory', 'knowledge-graph', 'persistent', 'cross-session'],
    popularity: 92,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
    configExample: `{
  "mcpServers": {
    "memory": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-memory"]
    }
  }
}`,
  },

  {
    id: 'filesystem',
    name: 'filesystem',
    displayName: 'Filesystem MCP',
    description: '安全的文件系统访问服务器，支持读写、搜索、目录浏览，可限定工作目录范围',
    category: 'storage',
    status: 'active',
    installCommand:
      'claude mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/allowed/dir',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['file-read', 'file-write', 'file-search', 'directory', 'sandbox'],
    popularity: 95,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem',
    configExample: `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/projects"]
    }
  }
}`,
  },

  {
    id: 'supabase',
    name: 'supabase',
    displayName: 'Supabase MCP',
    description: 'Supabase 数据库与后端服务集成，支持 Postgres 数据操作、Auth 认证、Storage 存储与 Realtime 实时订阅',
    category: 'storage',
    status: 'active',
    installCommand: '参照 Supabase 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['database', 'auth', 'storage', 'realtime', 'backend'],
    popularity: 85,
    officialUrl: 'https://github.com/supabase/mcp',
    configExample: `{
  "mcpServers": {
    "supabase": {
      "command": "npx",
      "args": ["-y", "@supabase/mcp-server-supabase"],
      "env": { "SUPABASE_ACCESS_TOKEN": "<your-token>" }
    }
  }
}`,
  },

  {
    id: 'postgresql',
    name: 'postgresql',
    displayName: 'PostgreSQL MCP',
    description: 'PostgreSQL 数据库服务器，支持安全查询与 Schema 探索，自动发现表结构与关系',
    category: 'storage',
    status: 'active',
    installCommand:
      'claude mcp add postgres -- npx -y @modelcontextprotocol/server-postgres postgresql://localhost/mydb',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['database', 'sql', 'schema', 'query', 'postgres'],
    popularity: 88,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/postgres',
    configExample: `{
  "mcpServers": {
    "postgres": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]
    }
  }
}`,
  },

  // ============== 设计开发 (design-dev) - 4 个 ==============

  {
    id: 'figma',
    name: 'figma',
    displayName: 'Figma MCP',
    description: 'Figma 设计稿读取服务器，支持获取组件信息、设计令牌同步、布局结构提取，让 Agent 理解设计意图',
    category: 'design-dev',
    status: 'active',
    installCommand: '参照 Figma 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['design', 'components', 'design-tokens', 'layout', 'prototype'],
    popularity: 87,
    officialUrl: 'https://github.com/GLips/Figma-Context-MCP',
    configExample: `{
  "mcpServers": {
    "figma": {
      "command": "npx",
      "args": ["-y", "figma-developer-mcp", "--stdio"],
      "env": { "FIGMA_API_KEY": "<your-figma-api-key>" }
    }
  }
}`,
  },

  {
    id: 'github',
    name: 'github',
    displayName: 'GitHub MCP',
    description: 'GitHub 仓库操作服务器，支持仓库管理、PR 审查、Issue 跟踪、Actions 工作流与代码搜索',
    category: 'design-dev',
    status: 'active',
    installCommand: 'claude mcp add github -- npx -y @modelcontextprotocol/server-github',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['repo', 'pull-request', 'issue', 'actions', 'code-search'],
    popularity: 96,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/github',
    configExample: `{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "<your-token>" }
    }
  }
}`,
  },

  {
    id: 'context7',
    name: 'context7',
    displayName: 'Context7 MCP',
    description: '库文档实时查询服务器，获取最新版本的第三方库文档与示例，避免使用过时 API',
    category: 'design-dev',
    status: 'active',
    installCommand: 'claude mcp add context7 -- npx -y @upstash/context7-mcp',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['docs', 'library', 'real-time', 'api-reference', 'examples'],
    popularity: 83,
    officialUrl: 'https://github.com/upstash/context7',
    configExample: `{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp"]
    }
  }
}`,
  },

  {
    id: 'sequential-thinking',
    name: 'sequential-thinking',
    displayName: 'Sequential Thinking MCP',
    description: '结构化推理服务器，引导 Agent 进行分步骤、可回溯的思维链推理，适合复杂问题拆解',
    category: 'design-dev',
    status: 'active',
    installCommand:
      'claude mcp add sequential-thinking -- npx -y @modelcontextprotocol/server-sequential-thinking',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['reasoning', 'thinking', 'structured', 'step-by-step', 'revisable'],
    popularity: 80,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
    configExample: `{
  "mcpServers": {
    "sequential-thinking": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-sequential-thinking"]
    }
  }
}`,
  },

  // ============== 监控通讯 (monitoring) - 4 个 ==============

  {
    id: 'sentry',
    name: 'sentry',
    displayName: 'Sentry MCP',
    description: 'Sentry 错误追踪与监控服务器，查询错误事件、堆栈信息、发布版本与告警，辅助快速定位线上问题',
    category: 'monitoring',
    status: 'active',
    installCommand: '参照 Sentry 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['error-tracking', 'monitoring', 'alerts', 'stacktrace', 'releases'],
    popularity: 78,
    officialUrl: 'https://github.com/getsentry/sentry-mcp',
    configExample: `{
  "mcpServers": {
    "sentry": {
      "command": "npx",
      "args": ["-y", "@sentry/mcp-server"],
      "env": { "SENTRY_AUTH_TOKEN": "<your-token>" }
    }
  }
}`,
  },

  {
    id: 'slack',
    name: 'slack',
    displayName: 'Slack MCP',
    description: 'Slack 消息服务器，支持发送消息、管理频道、查询历史记录与用户信息，打通团队协作',
    category: 'monitoring',
    status: 'active',
    installCommand: 'claude mcp add slack -- npx -y @modelcontextprotocol/server-slack',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['messaging', 'channels', 'notifications', 'team-collab'],
    popularity: 84,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/slack',
    configExample: `{
  "mcpServers": {
    "slack": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-slack"],
      "env": {
        "SLACK_BOT_TOKEN": "<xoxb-token>",
        "SLACK_TEAM_ID": "<team-id>"
      }
    }
  }
}`,
  },

  {
    id: 'email',
    name: 'email',
    displayName: 'Email MCP',
    description: '邮件服务器，支持通过 SMTP/IMAP 发送与管理邮件，可结合 Agent 实现智能邮件处理与通知',
    category: 'monitoring',
    status: 'beta',
    installCommand: '参照 Email MCP 官方集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['email', 'smtp', 'imap', 'notifications'],
    popularity: 65,
    officialUrl: 'https://github.com/modelcontextprotocol/servers',
    configExample: `{
  "mcpServers": {
    "email": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-email"],
      "env": {
        "SMTP_HOST": "smtp.example.com",
        "SMTP_USER": "<user>",
        "SMTP_PASS": "<pass>"
      }
    }
  }
}`,
  },

  {
    id: 'websocket',
    name: 'websocket',
    displayName: 'WebSocket MCP',
    description: 'WebSocket 实时通信服务器，支持长连接、事件流订阅与双向消息推送，适用于实时数据场景',
    category: 'monitoring',
    status: 'beta',
    installCommand: '参照 WebSocket MCP 官方集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['realtime', 'streaming', 'events', 'bidirectional'],
    popularity: 60,
    officialUrl: 'https://github.com/modelcontextprotocol/servers',
    configExample: `{
  "mcpServers": {
    "websocket": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-websocket"],
      "env": { "WS_URL": "ws://localhost:8080" }
    }
  }
}`,
  },

  // ============== 搜索智能 (search) - 4 个 ==============

  {
    id: 'brave-search',
    name: 'brave-search',
    displayName: 'Brave Search MCP',
    description: 'Brave 网络搜索引擎服务器，支持网页搜索、新闻、图片与视频检索，提供隐私友好的搜索结果',
    category: 'search',
    status: 'active',
    installCommand: 'claude mcp add brave-search -- npx -y @modelcontextprotocol/server-brave-search',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['web-search', 'news', 'images', 'videos', 'privacy'],
    popularity: 86,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/brave-search',
    configExample: `{
  "mcpServers": {
    "brave-search": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-brave-search"],
      "env": { "BRAVE_API_KEY": "<your-api-key>" }
    }
  }
}`,
  },

  {
    id: 'perplexity',
    name: 'perplexity',
    displayName: 'Perplexity MCP',
    description: 'Perplexity AI 搜索服务器，提供带引用的 AI 增强搜索答案，适合深度研究与事实核查',
    category: 'search',
    status: 'active',
    installCommand: '参照 Perplexity 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['ai-search', 'research', 'citations', 'fact-check', 'answers'],
    popularity: 82,
    officialUrl: 'https://docs.perplexity.ai',
    configExample: `{
  "mcpServers": {
    "perplexity": {
      "command": "npx",
      "args": ["-y", "perplexity-mcp"],
      "env": { "PERPLEXITY_API_KEY": "<your-api-key>" }
    }
  }
}`,
  },

  {
    id: 'tavily',
    name: 'tavily',
    displayName: 'Tavily MCP',
    description: 'Tavily 研究级搜索服务器，专为 AI Agent 设计，支持深度搜索、内容抽取与结果精炼',
    category: 'search',
    status: 'active',
    installCommand: 'claude mcp add tavily -- npx -y tavily-mcp',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['research', 'extraction', 'deep-search', 'ai-optimized'],
    popularity: 79,
    officialUrl: 'https://github.com/tavily-ai/tavily-mcp',
    configExample: `{
  "mcpServers": {
    "tavily": {
      "command": "npx",
      "args": ["-y", "tavily-mcp"],
      "env": { "TAVILY_API_KEY": "<your-api-key>" }
    }
  }
}`,
  },

  {
    id: 'exa',
    name: 'exa',
    displayName: 'Exa MCP',
    description: 'Exa 语义搜索引擎服务器，基于神经网络理解查询意图，提供高质量的相关内容与推荐',
    category: 'search',
    status: 'beta',
    installCommand: '参照 Exa 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['semantic-search', 'neural', 'recommendations', 'embeddings'],
    popularity: 70,
    officialUrl: 'https://docs.exa.ai',
    configExample: `{
  "mcpServers": {
    "exa": {
      "command": "npx",
      "args": ["-y", "exa-mcp-server"],
      "env": { "EXA_API_KEY": "<your-api-key>" }
    }
  }
}`,
  },

  // ============== 项目管理 (project-mgmt) - 3 个 ==============

  {
    id: 'linear',
    name: 'linear',
    displayName: 'Linear MCP',
    description: 'Linear 项目管理服务器，支持 Issue 跟踪、项目看板、Cycle 迭代与团队工作流管理',
    category: 'project-mgmt',
    status: 'active',
    installCommand: '参照 Linear 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['issues', 'projects', 'cycles', 'boards', 'workflow'],
    popularity: 81,
    officialUrl: 'https://github.com/linear/linear-mcp',
    configExample: `{
  "mcpServers": {
    "linear": {
      "command": "npx",
      "args": ["-y", "@linear/mcp-server"],
      "env": { "LINEAR_API_KEY": "<your-api-key>" }
    }
  }
}`,
  },

  {
    id: 'notion',
    name: 'notion',
    displayName: 'Notion MCP',
    description: 'Notion 文档与知识库服务器，支持页面读写、数据库查询、内容搜索与知识管理',
    category: 'project-mgmt',
    status: 'active',
    installCommand: 'claude mcp add notion -- npx -y @modelcontextprotocol/server-notion',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['docs', 'knowledge-base', 'pages', 'database', 'search'],
    popularity: 89,
    officialUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/notion',
    configExample: `{
  "mcpServers": {
    "notion": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-notion"],
      "env": { "NOTION_API_KEY": "<your-integration-token>" }
    }
  }
}`,
  },

  {
    id: 'jira',
    name: 'jira',
    displayName: 'Jira MCP',
    description: 'Jira 任务跟踪服务器，支持 Issue 管理、Sprint 冲刺、看板视图与项目报表查询',
    category: 'project-mgmt',
    status: 'active',
    installCommand: '参照 Atlassian Jira 官方 MCP 集成文档安装',
    supportedAgents: SUPPORTED_AGENTS,
    capabilities: ['issues', 'sprints', 'boards', 'reports', 'agile'],
    popularity: 83,
    officialUrl: 'https://github.com/sooperset/mcp-atlassian',
    configExample: `{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "mcp-atlassian"],
      "env": {
        "JIRA_URL": "https://your-domain.atlassian.net",
        "JIRA_USERNAME": "<email>",
        "JIRA_API_TOKEN": "<token>"
      }
    }
  }
}`,
  },
]

// ----------------------------------------------------
// 分类元信息
// ----------------------------------------------------

/** 分类中文标签映射 */
export const MCP_CATEGORY_LABELS: Record<McpCategory, string> = {
  storage: '数据存储',
  'design-dev': '设计开发',
  monitoring: '监控通讯',
  search: '搜索智能',
  'project-mgmt': '项目管理',
}

// ----------------------------------------------------
// 工具函数
// ----------------------------------------------------

/**
 * 获取所有预置 MCP 服务器
 * @returns 服务器定义数组（返回副本，避免外部修改）
 */
export function getAllMcpServers(): McpServerDefinition[] {
  return MCP_SERVERS.map((s) => ({ ...s }))
}

/**
 * 按分类获取 MCP 服务器
 * @param category 分类标识
 * @returns 该分类下的服务器定义数组
 */
export function getMcpServersByCategory(category: McpCategory): McpServerDefinition[] {
  return MCP_SERVERS.filter((s) => s.category === category).map((s) => ({ ...s }))
}

/**
 * 按 ID 获取单个 MCP 服务器
 * @param id 服务器唯一标识
 * @returns 服务器定义，未找到返回 undefined
 */
export function getMcpServerById(id: string): McpServerDefinition | undefined {
  const server = MCP_SERVERS.find((s) => s.id === id)
  return server ? { ...server } : undefined
}

/**
 * 关键词搜索 MCP 服务器
 * 搜索范围：id / name / displayName / description / capabilities
 * @param query 搜索关键词（不区分大小写）
 * @returns 匹配的服务器定义数组
 */
export function searchMcpServers(query: string): McpServerDefinition[] {
  if (!query || !query.trim()) {
    return getAllMcpServers()
  }
  const q = query.toLowerCase().trim()
  return MCP_SERVERS.filter(
    (s) =>
      s.id.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.displayName.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.capabilities.some((c) => c.toLowerCase().includes(q)),
  ).map((s) => ({ ...s }))
}

/**
 * 获取所有正式可用（active）的 MCP 服务器
 * @returns 状态为 active 的服务器定义数组
 */
export function getActiveMcpServers(): McpServerDefinition[] {
  return MCP_SERVERS.filter((s) => s.status === 'active').map((s) => ({ ...s }))
}

// ----------------------------------------------------
// 统计常量
// ----------------------------------------------------

/** MCP 服务器目录统计信息 */
export const MCP_STATS: {
  /** 服务器总数 */
  total: number
  /** 各状态数量 */
  byStatus: Record<'active' | 'beta' | 'planned', number>
  /** 各分类数量 */
  byCategory: Record<McpCategory, number>
  /** 平均人气值 */
  avgPopularity: number
} = {
  total: MCP_SERVERS.length,
  byStatus: {
    active: MCP_SERVERS.filter((s) => s.status === 'active').length,
    beta: MCP_SERVERS.filter((s) => s.status === 'beta').length,
    planned: MCP_SERVERS.filter((s) => s.status === 'planned').length,
  },
  byCategory: {
    storage: MCP_SERVERS.filter((s) => s.category === 'storage').length,
    'design-dev': MCP_SERVERS.filter((s) => s.category === 'design-dev').length,
    monitoring: MCP_SERVERS.filter((s) => s.category === 'monitoring').length,
    search: MCP_SERVERS.filter((s) => s.category === 'search').length,
    'project-mgmt': MCP_SERVERS.filter((s) => s.category === 'project-mgmt').length,
  },
  avgPopularity: Math.round(
    MCP_SERVERS.reduce((sum, s) => sum + (s.popularity ?? 0), 0) / MCP_SERVERS.length,
  ),
}

// ----------------------------------------------------
// 种子化：将预置目录写入数据库（首次访问 MCP 管理时自动执行）
// ----------------------------------------------------

/**
 * 从预置定义解析出可写入数据库的字段
 * 解析 configExample 提取 command/args/env，失败时尝试 installCommand 兜底
 */
export function parseMcpDefForDb(def: McpServerDefinition): {
  name: string
  description: string
  transport: string
  command: string
  args: string  // JSON string
  url: string
  env: string   // JSON string
} {
  let command = ''
  let args: string[] = []
  let env: Record<string, string> = {}
  let url = ''

  // 1. 解析 configExample
  if (def.configExample) {
    try {
      const parsed = JSON.parse(def.configExample)
      const servers = parsed.mcpServers || parsed
      const firstKey = Object.keys(servers)[0]
      if (firstKey && servers[firstKey]) {
        const cfg = servers[firstKey]
        command = cfg.command || ''
        args = Array.isArray(cfg.args) ? cfg.args : []
        env = cfg.env && typeof cfg.env === 'object' ? cfg.env : {}
        if (cfg.url) url = cfg.url
      }
    } catch {
      // configExample 解析失败，忽略
    }
  }

  // 2. 兜底：从 installCommand 提取（格式：claude mcp add xxx -- npx -y xxx）
  if (!command && def.installCommand) {
    const m = def.installCommand.match(/--\s*(.+)$/)
    if (m) {
      const parts = m[1].trim().split(/\s+/)
      command = parts[0] || ''
      args = parts.slice(1)
    }
  }

  return {
    name: def.name,
    description: def.description,
    transport: url ? 'http' : 'stdio',
    command,
    args: JSON.stringify(args),
    url,
    env: JSON.stringify(env),
  }
}
