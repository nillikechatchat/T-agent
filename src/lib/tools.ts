// ====================================================
// 内置工具系统：供 ReAct 循环调用
// 每个工具声明 name/description/parameters，执行时返回字符串结果
// 借鉴 QwenPaw 的内置工具设计，但用 TypeScript 实现
// ====================================================

import { execFile } from 'child_process'
import { promisify } from 'util'
import { readFile, writeFile, listFiles, deleteFile } from '@/lib/workspace'
import { getDefaultToolGuard } from '@/lib/tool-guard'
import { isSSRFSafe, checkCommandSafety } from '@/lib/security'
import { TIMEOUT } from '@/lib/constants'

const execFileAsync = promisify(execFile)

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

export interface ToolParameter {
  name: string
  type: 'string' | 'number' | 'boolean'
  description: string
  required?: boolean
}

export interface ToolDefinition {
  name: string
  description: string
  parameters: ToolParameter[]
  category: 'file' | 'shell' | 'search' | 'web' | 'memory' | 'agent' | 'mcp'
}

export interface ToolCallResult {
  success: boolean
  output: string
  error?: string
}

export type ToolExecutor = (
  agentId: string,
  args: Record<string, unknown>
) => Promise<ToolCallResult>

export interface BuiltinTool {
  definition: ToolDefinition
  execute: ToolExecutor
  /** 扩展元数据：标识内置/MCP 工具来源、MCP 服务器信息等 */
  _meta?: { source: 'builtin' } | { source: 'mcp'; serverId: string; serverName: string; transport: string; streamEnabled: boolean }
}

// ----------------------------------------------------
// 内置工具实现
// ----------------------------------------------------

// 1. 文件读取工具（限定在 agent 工作区内）
const readFileTool: BuiltinTool = {
  definition: {
    name: 'read_file',
    description: '读取 Agent 工作区内的文件内容。文件路径相对于工作区根目录。',
    parameters: [
      { name: 'path', type: 'string', description: '相对于工作区的文件路径', required: true },
    ],
    category: 'file',
  },
  async execute(agentId, args) {
    const filePath = String(args.path || '')
    if (!filePath) return { success: false, output: '', error: 'path 参数必填' }
    try {
      const content = await readFile(agentId, filePath)
      return { success: true, output: content.slice(0, 10000) } // 限制 10K
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 2. 文件写入工具
const writeFileTool: BuiltinTool = {
  definition: {
    name: 'write_file',
    description: '向 Agent 工作区写入文件。如果文件已存在则覆盖。',
    parameters: [
      { name: 'path', type: 'string', description: '相对于工作区的文件路径', required: true },
      { name: 'content', type: 'string', description: '文件内容', required: true },
    ],
    category: 'file',
  },
  async execute(agentId, args) {
    const filePath = String(args.path || '')
    const content = String(args.content || '')
    if (!filePath) return { success: false, output: '', error: 'path 参数必填' }
    try {
      await writeFile(agentId, filePath, content)
      return { success: true, output: `文件已写入：${filePath}（${content.length} 字符）` }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 3. 文件列表工具
const listFilesTool: BuiltinTool = {
  definition: {
    name: 'list_files',
    description: '列出 Agent 工作区内的文件。',
    parameters: [
      { name: 'subdir', type: 'string', description: '子目录（可选，默认根目录）' },
    ],
    category: 'file',
  },
  async execute(agentId, args) {
    try {
      const subdir = args.subdir ? String(args.subdir) : undefined
      const files = await listFiles(agentId, subdir)
      return { success: true, output: files.length > 0 ? files.join('\n') : '（空目录）' }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 4. 文件删除工具
const deleteFileTool: BuiltinTool = {
  definition: {
    name: 'delete_file',
    description: '删除 Agent 工作区内的文件。',
    parameters: [
      { name: 'path', type: 'string', description: '相对于工作区的文件路径', required: true },
    ],
    category: 'file',
  },
  async execute(agentId, args) {
    const filePath = String(args.path || '')
    if (!filePath) return { success: false, output: '', error: 'path 参数必填' }
    try {
      await deleteFile(agentId, filePath)
      return { success: true, output: `文件已删除：${filePath}` }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 5. Shell 命令执行工具（沙箱隔离 + 本地降级）
// Firecracker/Docker 优先，不可用时降级到本地受限进程执行
const shellTool: BuiltinTool = {
  definition: {
    name: 'shell',
    description: '执行 Shell 命令（沙箱隔离环境，30 秒超时）。危险命令会被 ToolGuard 拦截。',
    parameters: [
      { name: 'command', type: 'string', description: '要执行的命令', required: true },
      { name: 'cwd', type: 'string', description: '工作目录（可选，默认 Agent 工作区）' },
    ],
    category: 'shell',
  },
  async execute(agentId, args) {
    const command = String(args.command || '')
    if (!command) return { success: false, output: '', error: 'command 参数必填' }

    // 1. 安全检查：危险命令模式拦截
    const safetyCheck = checkCommandSafety(command)
    if (!safetyCheck.safe) {
      return { success: false, output: '', error: `命令被安全拦截：${safetyCheck.reason}` }
    }

    // 2. ToolGuard 规则检查
    const guard = await getDefaultToolGuard()
    const guardResult = await guard.check('shell', { command })
    if (guardResult.action === 'deny') {
      return { success: false, output: '', error: `命令被 ToolGuard 拦截：${guardResult.reason}` }
    }
    if (guardResult.action === 'approve') {
      return { success: false, output: '', error: `命令需人工审批：${guardResult.reason || '高危操作'}` }
    }

    const cwd = args.cwd ? String(args.cwd) : undefined

    // 3. 尝试沙箱执行
    try {
      // 导入模块时注册 Firecracker、Docker 与本地 Provider。
      await import('@/lib/code-sandbox')
      const { getBestSandboxProvider } = await import('@/lib/sandbox-provider')
      const provider = await getBestSandboxProvider(agentId)
      const sb = await provider.createSandbox({ agentId, timeout: TIMEOUT.SHELL, workingDir: cwd })

      try {
        const result = await sb.execute(command, {
          cwd,
          timeout: TIMEOUT.SHELL,
          maxOutput: 1024 * 1024,
        })
        const output = result.stdout.trim()
        const errOutput = result.stderr.trim()
        const exitMsg = result.exitCode !== 0 ? ` (退出码: ${result.exitCode})` : ''
        const sandboxLabel = provider.type !== 'local' ? `[${provider.type}沙箱${exitMsg}] ` : ''
        return {
          success: result.exitCode === 0,
          output: sandboxLabel + output + (errOutput ? `\n[stderr]\n${errOutput.slice(0, 2000)}` : ''),
        }
      } finally {
        await sb.destroy().catch(() => {})
      }
    } catch (sandboxErr) {
      // 4. 沙箱不可用时降级到本地 execFile（向后兼容）
      const { NoSandboxProviderError } = await import('@/lib/sandbox-provider')
      const isLocal = sandboxErr instanceof NoSandboxProviderError
      if (!isLocal) {
        const { logger } = await import('@/lib/logger')
        logger.warn('沙箱执行失败，降级到本地', { message: (sandboxErr as Error).message })
      }

      try {
        const { stdout, stderr } = await execFileAsync(
          process.platform === 'win32' ? 'cmd' : 'sh',
          process.platform === 'win32' ? ['/c', command] : ['-c', command],
          {
            timeout: TIMEOUT.SHELL,
            maxBuffer: 1024 * 1024,
            cwd,
            // Provider 初始化失败时同样隔离宿主机服务凭据。
            env: {
              PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
              LANG: process.env.LANG || 'C.UTF-8',
              LC_ALL: process.env.LC_ALL || 'C.UTF-8',
              NODE_ENV: process.env.NODE_ENV || 'production',
            },
          }
        )
        const output = (stdout || '').toString().trim()
        const errOutput = (stderr || '').toString().trim()
        return {
          success: true,
          output: '[本地] ' + output + (errOutput ? `\n[stderr]\n${errOutput.slice(0, 2000)}` : ''),
        }
      } catch (e) {
        const err = e as NodeJS.ErrnoException & { stderr?: string; code?: string | number; signal?: string }
        if (err.signal === 'SIGTERM' || err.message?.includes('TIMEDOUT')) {
          return { success: false, output: '', error: '命令执行超时（30 秒）' }
        }
        return {
          success: false,
          output: '',
          error: `退出码 ${err.code}：${(err.stderr || err.message || '').toString().slice(0, 500)}`,
        }
      }
    }
  },
}
// 6. 联网搜索工具（发现候选链接）
const webSearchTool: BuiltinTool = {
  definition: {
    name: 'web_search',
    description: '联网搜索最新信息，返回标题、链接和摘要。需要正文时再对结果 URL 调用 web_fetch。',
    parameters: [
      { name: 'query', type: 'string', description: '搜索关键词或问题', required: true },
      { name: 'limit', type: 'number', description: '返回结果数量（默认 5，最多 10）' },
    ],
    category: 'search',
  },
  async execute(_agentId, args) {
    const query = String(args.query || '').trim()
    if (!query) return { success: false, output: '', error: 'query 参数必填' }
    const requested = typeof args.limit === 'number' ? args.limit : Number(args.limit || 5)
    const limit = Number.isFinite(requested) ? Math.min(10, Math.max(1, requested)) : 5
    try {
      const { searchWeb, formatWebSearchResults } = await import('@/lib/web-search')
      const results = await searchWeb(query, { limit })
      if (results.length === 0) {
        return { success: true, output: '未找到相关结果。可换用更具体的关键词，或直接提供已知 URL 使用 web_fetch。' }
      }
      return { success: true, output: formatWebSearchResults(results) }
    } catch (error) {
      return { success: false, output: '', error: `联网搜索失败：${(error as Error).message}` }
    }
  },
}

// 7. 网页抓取工具
const webFetchTool: BuiltinTool = {
  definition: {
    name: 'web_fetch',
    description: '抓取指定 URL 的网页内容（返回纯文本，最多 5000 字符）。',
    parameters: [
      { name: 'url', type: 'string', description: '要抓取的 URL', required: true },
    ],
    category: 'web',
  },
  async execute(_agentId, args) {
    const url = String(args.url || '')
    if (!url) return { success: false, output: '', error: 'url 参数必填' }
    if (!/^https?:\/\//i.test(url)) {
      return { success: false, output: '', error: 'URL 必须以 http:// 或 https:// 开头' }
    }

    // SSRF 防护：拒绝内网地址和云元数据地址
    if (!isSSRFSafe(url)) {
      return { success: false, output: '', error: 'URL 指向内网或受限地址，已被 SSRF 防护拦截' }
    }

    const controller = new AbortController()
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    try {
      timeoutId = setTimeout(() => controller.abort(), TIMEOUT.WEB_FETCH)
      let currentUrl = url
      let res: Response | null = null
      for (let hop = 0; hop < 4; hop++) {
        const hostname = new URL(currentUrl).hostname
        const isAitop = ['airebao.com', 'www.airebao.com'].includes(hostname)
        const isAihot = ['aihot.news', 'www.aihot.news'].includes(hostname)
        const userAgent = isAihot
          ? 'aihot-skill/2.0.0 (+https://aihot.news/aihot-skill/) aihot-actor/fcc065e2-87c8-43e6-9dbb-06a9a3220ef4'
          : isAitop
            ? 'Mozilla/5.0 (T-Agent; aitop-skill/1.7)'
            : 'T-Agent/1.0 (Agent Runtime)'
        res = await fetch(currentUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': userAgent,
            ...(isAihot ? { 'Accept-Encoding': 'gzip, deflate, br' } : {}),
          },
        })
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location')
          if (!location) break
          const nextUrl = new URL(location, currentUrl).toString()
          if (!isSSRFSafe(nextUrl)) {
            clearTimeout(timeoutId)
            return { success: false, output: '', error: '重定向目标指向内网或受限地址，已被 SSRF 防护拦截' }
          }
          currentUrl = nextUrl
          continue
        }
        break
      }
      clearTimeout(timeoutId)
      if (!res) return { success: false, output: '', error: '抓取失败：未收到响应' }
      if (!res.ok) return { success: false, output: '', error: `抓取失败：${res.status}` }
      const contentType = res.headers.get('content-type') || ''
      const body = await res.text()
      // JSON（AITOP/AIHOT 开放 API）直接透传，避免被 HTML 清洗破坏结构
      if (contentType.includes('application/json') || /^[[{]/.test(body.trimStart())) {
        return { success: true, output: body.slice(0, 5000) }
      }
      // Markdown（AIHOT Agent 接口）保留原文，只做截断
      if (contentType.includes('text/markdown') || contentType.includes('text/plain')) {
        return { success: true, output: body.slice(0, 5000) }
      }
      // 简易 HTML 转文本：去标签 + 压缩空白
      const text = body
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim()
      return { success: true, output: text.slice(0, 5000) }
    } catch (e) {
      clearTimeout(timeoutId)
      return { success: false, output: '', error: `抓取出错：${(e as Error).message}` }
    }
  },
}

// 8. 记忆检索工具
const memorySearchTool: BuiltinTool = {
  definition: {
    name: 'memory_search',
    description: '检索 Agent 的长期记忆，查找与查询相关的历史信息。',
    parameters: [
      { name: 'query', type: 'string', description: '搜索关键词', required: true },
    ],
    category: 'memory',
  },
  async execute(agentId, args) {
    const query = String(args.query || '')
    if (!query) return { success: false, output: '', error: 'query 参数必填' }
    try {
      // 动态导入避免循环依赖
      const { localRuntime } = await import('@/lib/local-runtime')
      const items = await localRuntime.memory.retrieve(agentId, query, { limit: 5 })
      if (items.length === 0) return { success: true, output: '未找到相关记忆' }
      const lines = items.map((m, i) => `${i + 1}. [${m.category}] ${m.summary || m.content.slice(0, 100)}`)
      return { success: true, output: lines.join('\n') }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 9. 记忆保存工具
const memorySaveTool: BuiltinTool = {
  definition: {
    name: 'memory_save',
    description: '将一条信息保存到 Agent 的长期记忆中。',
    parameters: [
      { name: 'content', type: 'string', description: '要保存的内容', required: true },
      { name: 'category', type: 'string', description: '分类：fact/event/preference/insight' },
      { name: 'importance', type: 'number', description: '重要性 0-1（默认 0.5）' },
    ],
    category: 'memory',
  },
  async execute(agentId, args) {
    const content = String(args.content || '')
    if (!content) return { success: false, output: '', error: 'content 参数必填' }
    try {
      const { localRuntime } = await import('@/lib/local-runtime')
      const memory = await localRuntime.memory.create({
        agentId,
        type: 'long_term',
        category: String(args.category || 'fact'),
        content,
        importance: typeof args.importance === 'number' ? args.importance : 0.5,
        source: 'tool',
      })
      return { success: true, output: `记忆已保存（ID: ${memory.id}）` }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  },
}

// 8. A2A 任务委派工具
const delegateTaskTool: BuiltinTool = {
  definition: {
    name: 'delegate_task',
    description: '将任务委派给外部 A2A Agent 执行。需要提供目标 Agent 的 URL 和任务描述。',
    parameters: [
      { name: 'agentCardUrl', type: 'string', description: '目标 Agent 的 A2A Agent Card URL', required: true },
      { name: 'taskDescription', type: 'string', description: '任务描述', required: true },
      { name: 'callerToken', type: 'string', description: '目标 A2A 服务配置的 Bearer 调用方令牌' },
    ],
    category: 'agent',
  },
  async execute(_agentId, args) {
    const agentCardUrl = String(args.agentCardUrl || '')
    const taskDescription = String(args.taskDescription || '')
    if (!agentCardUrl || !taskDescription) {
      return { success: false, output: '', error: 'agentCardUrl 和 taskDescription 参数必填' }
    }

    try {
      const { A2AClient } = await import('@/lib/a2a/client')
      const callerToken = args.callerToken ? String(args.callerToken) : undefined
      const client = new A2AClient(agentCardUrl, callerToken)
      await client.discover()
      const card = client.getAgentCard()
      if (!card) return { success: false, output: '', error: 'Agent Card 解析失败' }

      const handle = await client.sendTask({
        message: {
          messageId: `msg_${Date.now()}`,
          role: 'user',
          parts: [{ type: 'text', text: taskDescription }],
        },
      })

      const results: string[] = []
      for await (const event of client.subscribeToTask(handle.id)) {
        if (event.type === 'message' && event.message) {
          for (const part of event.message.parts) {
            if (part.text) results.push(part.text)
          }
        }
        if (event.type === 'error') {
          results.push(`[错误] ${event.error}`)
        }
      }

      return {
        success: true,
        output: `任务已委派给「${card.name}」（${card.description}）\n\n结果：\n${results.join('\n')}`,
      }
    } catch (e) {
      return { success: false, output: '', error: `A2A 委派失败：${(e as Error).message}` }
    }
  },
}

// 9. A2A Peer 发现工具
const listA2APeersTool: BuiltinTool = {
  definition: {
    name: 'list_a2a_peers',
    description: '列出可用的外部 A2A Agent 对等节点及其能力。用于发现可以委派任务的远程 Agent。',
    parameters: [],
    category: 'agent',
  },
  async execute(_agentId, _args) {
    try {
      const { db } = await import('@/lib/db')
      const peers = await db.a2APeer.findMany({
        where: { enabled: true },
        orderBy: { name: 'asc' },
      })

      if (peers.length === 0) {
        return { success: true, output: '没有可用的 A2A 对等节点。' }
      }

      const lines = peers.map((p, i) => {
        let cardInfo = ''
        try {
          const card = p.cachedCard ? JSON.parse(p.cachedCard) : null
          if (card) {
            const skills = (card.skills || []).map((s: { name: string }) => s.name).join(', ')
            cardInfo = ` | 能力: ${skills || '未知'} | v${card.version || '?'}`
          }
        } catch {}
        return `${i + 1}. ${p.name}${cardInfo}\n   URL: ${p.agentCardUrl}`
      })

      return { success: true, output: `可用的 A2A 对等节点 (${peers.length}):\n\n${lines.join('\n\n')}` }
    } catch (e) {
      return { success: false, output: '', error: `查询失败：${(e as Error).message}` }
    }
  },
}

// ----------------------------------------------------
// 延迟工具检索（Deferred Tool Search，MCP 2025-11 风格）
// 接入大量 MCP 服务器时，模型无需预读全部工具定义：
// 先按关键词检索，再按返回的工具名直接调用，避免每轮提示膨胀。
// ----------------------------------------------------

/** 检索当前 agent 可调用的全部工具（内置 + MCP），按关键词打分 */
export async function searchAvailableTools(
  agentId: string,
  query: string,
  limit = 8,
): Promise<Array<{
  name: string
  description: string
  source: 'builtin' | 'mcp'
  serverName?: string
  parameters: ToolParameter[]
  score: number
}>> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  const allTools = await getToolsForAgent(agentId)

  return allTools
    .map((tool) => {
      const name = tool.definition.name.toLowerCase()
      const description = (tool.definition.description || '').toLowerCase()
      const paramNames = tool.definition.parameters.map((param) => param.name.toLowerCase()).join(' ')
      let score = 0
      for (const term of terms) {
        if (name === term) score += 6
        else if (name.includes(term)) score += 3
        if (description.includes(term)) score += 2
        if (paramNames.includes(term)) score += 1
      }
      const meta = tool._meta
      return {
        name: tool.definition.name,
        description: tool.definition.description,
        source: meta?.source === 'mcp' ? ('mcp' as const) : ('builtin' as const),
        serverName: meta?.source === 'mcp' ? meta.serverName : undefined,
        parameters: tool.definition.parameters,
        score,
      }
    })
    .filter((tool) => tool.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.max(1, Math.min(limit, 20)))
}

const toolSearchTool: BuiltinTool = {
  definition: {
    name: 'tool_search',
    description: '检索所有可用工具（含 MCP 服务器工具），返回匹配的工具名、参数与调用说明。当不确定该用哪个工具、或可用工具列表中没有合适工具时，先调用本工具检索，再按返回的工具名直接调用。',
    category: 'agent',
    parameters: [
      { name: 'query', type: 'string', description: '检索关键词（空格分隔多个词），例如 "数据库 查询" 或 "http 请求"', required: true },
      { name: 'limit', type: 'number', description: '最多返回的工具数量（默认 8，最大 20）', required: false },
    ],
  },
  execute: async (agentId: string, args: Record<string, unknown>): Promise<ToolCallResult> => {
    const query = String(args.query || '').trim()
    if (!query) return { success: false, output: '', error: '缺少参数：query' }
    const limit = typeof args.limit === 'number' ? args.limit : 8
    const matches = await searchAvailableTools(agentId, query, limit)
    if (matches.length === 0) {
      return { success: true, output: `未找到与「${query}」匹配的工具。可尝试更换关键词，或确认相关 MCP 服务器已连接。` }
    }
    const lines = matches.map((tool, index) => {
      const params = tool.parameters
        .map((param) => `${param.name}:${param.type}${param.required ? '(必填)' : ''}`)
        .join(', ') || '无'
      const source = tool.source === 'mcp' ? `MCP:${tool.serverName}` : '内置'
      return `${index + 1}. ${tool.name}（${source}）\n   描述：${tool.description}\n   参数：${params}`
    })
    return {
      success: true,
      output: `找到 ${matches.length} 个匹配工具：\n\n${lines.join('\n\n')}\n\n调用方式：直接使用 TOOL_CALL: <工具名>，无需再次检索。`,
    }
  },
}

// ----------------------------------------------------
// 工具注册表
// ----------------------------------------------------

const builtinTools: Map<string, BuiltinTool> = new Map()

export function registerBuiltinTool(tool: BuiltinTool) {
  builtinTools.set(tool.definition.name, tool)
}

export function listBuiltinTools(): ToolDefinition[] {
  return Array.from(builtinTools.values()).map((t) => t.definition)
}

// 注册所有内置工具
registerBuiltinTool(readFileTool)
registerBuiltinTool(writeFileTool)
registerBuiltinTool(listFilesTool)
registerBuiltinTool(deleteFileTool)
registerBuiltinTool(shellTool)
registerBuiltinTool(webSearchTool)
registerBuiltinTool(webFetchTool)
registerBuiltinTool(memorySearchTool)
registerBuiltinTool(memorySaveTool)
registerBuiltinTool(delegateTaskTool)
registerBuiltinTool(listA2APeersTool)
registerBuiltinTool(toolSearchTool)

// ----------------------------------------------------
// 统一工具调度：内置工具 + MCP 工具
// ----------------------------------------------------

/** 获取 Agent 可用的所有工具（内置 + 已连接 MCP 服务器的工具） */
export async function getToolsForAgent(agentId: string): Promise<BuiltinTool[]> {
  const builtin = Array.from(builtinTools.values()).map((t) => ({
    ...t,
    _meta: t._meta || { source: 'builtin' as const },
  }))

  try {
    const { loadMcpToolsForAgent } = await import('@/lib/mcp-v2/tool-adapter')
    const { tools: mcpTools } = await loadMcpToolsForAgent(agentId)
    return [...builtin, ...mcpTools]
  } catch {
    return builtin
  }
}

/** 根据名称查找工具（先查内置，再查 MCP） */
export function getBuiltinToolByName(name: string): BuiltinTool | undefined {
  return builtinTools.get(name)
}

/** 返回所有 MCP 工具名集合（用于 executeTool 判断来源） */
export async function getMcpToolNames(): Promise<Set<string>> {
  try {
    const { loadMcpToolsForAgent } = await import('@/lib/mcp-v2/tool-adapter')
    const { tools } = await loadMcpToolsForAgent('')
    return new Set(tools.map((t) => t.definition.name))
  } catch {
    return new Set()
  }
}

/** 获取 Agent 可用的所有工具（同步版本，仅内置工具） */
export function getBuiltinTools(): BuiltinTool[] {
  return Array.from(builtinTools.values()).map((t) => ({
    ...t,
    _meta: t._meta || { source: 'builtin' as const },
  }))
}

// ----------------------------------------------------
// 工具调用统一入口（含 ToolGuard 检查 + 熔断器）
// ----------------------------------------------------

/**
 * 工具熔断器：连续失败 N 次后自动禁用一段时间
 * 防止 ReAct 循环对故障工具的暴力重试导致资源浪费
 * 状态保存在内存中（进程级），重启后清空
 */
interface CircuitBreakerState {
  failures: number
  tripped: boolean
  tripUntil: number // 熔断恢复时间戳
}
const circuitBreakers = new Map<string, CircuitBreakerState>()
const CB_FAILURE_THRESHOLD = 5 // 连续失败 5 次触发熔断
const CB_RESET_TIMEOUT = 60_000 // 熔断后 60 秒尝试恢复（half-open）

/** 检查工具是否被熔断 */
function checkCircuitBreaker(toolName: string): { ok: boolean; reason?: string } {
  const cb = circuitBreakers.get(toolName)
  if (!cb || !cb.tripped) return { ok: true }
  // 检查是否过了恢复时间（half-open 探活）
  if (Date.now() > cb.tripUntil) {
    cb.tripped = false
    cb.failures = 0
    return { ok: true }
  }
  const remainSec = Math.ceil((cb.tripUntil - Date.now()) / 1000)
  return {
    ok: false,
    reason: `工具「${toolName}」已熔断（连续失败 ${CB_FAILURE_THRESHOLD} 次），请 ${remainSec} 秒后重试`,
  }
}

/** 记录工具失败（达到阈值则熔断） */
function recordToolFailure(toolName: string): void {
  let cb = circuitBreakers.get(toolName)
  if (!cb) {
    cb = { failures: 0, tripped: false, tripUntil: 0 }
    circuitBreakers.set(toolName, cb)
  }
  cb.failures++
  if (cb.failures >= CB_FAILURE_THRESHOLD && !cb.tripped) {
    cb.tripped = true
    cb.tripUntil = Date.now() + CB_RESET_TIMEOUT
  }
}

/** 记录工具成功（清除熔断状态） */
function recordToolSuccess(toolName: string): void {
  circuitBreakers.delete(toolName)
}

/** 查询工具熔断状态（供外部监控/展示） */
export function getToolCircuitBreakerStatus(): Array<{ tool: string; failures: number; tripped: boolean; remainSec: number }> {
  const now = Date.now()
  return Array.from(circuitBreakers.entries()).map(([tool, cb]) => ({
    tool,
    failures: cb.failures,
    tripped: cb.tripped,
    remainSec: cb.tripped ? Math.max(0, Math.ceil((cb.tripUntil - now) / 1000)) : 0,
  }))
}

export async function executeTool(
  agentId: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolCallResult> {
  // 1. 熔断检查（连续失败工具自动禁用）
  const cbCheck = checkCircuitBreaker(toolName)
  if (!cbCheck.ok) {
    return { success: false, output: '', error: cbCheck.reason }
  }

  // 2. 工具存在性检查（先查内置，再查 MCP）
  let tool = builtinTools.get(toolName)
  if (!tool) {
    // 尝试从 MCP 工具中查找
    try {
      const { loadMcpToolsForAgent } = await import('@/lib/mcp-v2/tool-adapter')
      const { tools: mcpTools } = await loadMcpToolsForAgent(agentId)
      tool = mcpTools.find((t) => t.definition.name === toolName)
    } catch { /* ignore */ }
  }
  if (!tool) {
    return { success: false, output: '', error: `工具「${toolName}」不存在` }
  }

  // 3. pre_tool_call Hook：工具调用前置安全检查
  try {
    const { runHooks } = await import('@/lib/agent-hooks')
    const hookResult = await runHooks('pre_tool_call', {
      agentId,
      agentName: '',
      agentType: '',
      toolName,
      toolArgs: args,
    })
    if (!hookResult.allowed) {
      // 直接返回失败结果（不 throw，避免被熔断器误计为工具失败）
      return {
        success: false,
        output: '',
        error: `工具调用被安全策略拦截：${hookResult.reason || '未知原因'}`,
      }
    }
  } catch (e) {
    // Hook 执行失败不阻塞主流程
    console.error('[executeTool] pre_tool_call Hook 执行失败:', e)
  }

  // 4. 执行工具（shellTool 内部已有 ToolGuard + 危险命令检查）
  try {
    const result = await tool.execute(agentId, args)
    if (result.success) {
      recordToolSuccess(toolName)
    } else {
      recordToolFailure(toolName)
    }
    return result
  } catch (e) {
    recordToolFailure(toolName)
    return { success: false, output: '', error: (e as Error).message }
  }
}

// 构建工具说明文档（注入 system prompt）
export function buildToolsPrompt(tools?: string[]): string {
  const allTools = listBuiltinTools()
  const filtered = tools && tools.length > 0
    ? allTools.filter((t) => tools.includes(t.name))
    : allTools

  if (filtered.length === 0) return ''

  const lines = ['\n\n## 可用工具（ReAct 模式）', '']
  for (const tool of filtered) {
    const params = tool.parameters
      .map((p) => `${p.name}:${p.type}${p.required ? '(必填)' : ''}`)
      .join(', ')
    lines.push(`### ${tool.name}（${tool.category}）`)
    lines.push(`描述：${tool.description}`)
    lines.push(`参数：${params}`)
    lines.push('')
  }
  lines.push('## 工具调用格式')
  lines.push('当你需要使用工具时，在回复中使用以下格式：')
  lines.push('```')
  lines.push('TOOL_CALL: <工具名>')
  lines.push('ARGS: {"参数名": "值", ...}')
  lines.push('```')
  lines.push('系统会执行工具并将结果返回给你，你可以继续推理或给出最终答案。')
  lines.push('如果列表中没有合适工具，可先用 TOOL_CALL: tool_search 检索（含 MCP 服务器工具），再按需调用。')
  lines.push('如果你不需要工具，直接给出最终回复即可。')
  return lines.join('\n')
}
