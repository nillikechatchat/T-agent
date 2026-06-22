// ====================================================
// Runtime Adapter 抽象层
// 统一接口，支持多种 agent runtime 后端：
// 1. built-in：内置 LLM 运行时（现有 chatCompletion）
// 2. hermes：Hermes Agent CLI 运行时（技能/记忆/工具）
// 3. openclaw：OpenClaw CLI 运行时（TaskFlows/多模型）
// 4. mcp：MCP 协议运行时（未来扩展）
//
// 每个 runtime 拥有一个 prepared model loop：
// 接收 prompt → 驱动模型输出 → 处理工具调用 → 返回完成的 turn
// ====================================================

import { exec } from 'child_process'
import { promisify } from 'util'
import { chatCompletion } from '@/lib/llm'

const execAsync = promisify(exec)

// 通用 CLI 检测：检查命令是否存在于 PATH
async function detectCLI(command: string): Promise<boolean> {
  try {
    await execAsync(`which ${command} 2>/dev/null || command -v ${command} 2>/dev/null`, { timeout: 5000 })
    return true
  } catch {
    // 尝试 npm global bin
    try {
      await execAsync(`npm list -g ${command} 2>/dev/null`, { timeout: 5000 })
      return true
    } catch {
      return false
    }
  }
}

// 通用 CLI 执行：安全传递 prompt（防止命令注入）
async function execCLI(command: string, args: string[], prompt: string, timeout = 120000): Promise<string> {
  // 安全环境变量：只保留 PATH/HOME 等，移除 API Key
  const safeEnv: Record<string, string> = {}
  for (const key of ['PATH', 'HOME', 'USER', 'SHELL', 'LANG', 'LC_ALL', 'TERM']) {
    if (process.env[key]) safeEnv[key] = process.env[key]!
  }
  // 通过 stdin 传递 prompt，避免命令注入
  const { execFile } = await import('child_process')
  const { stdout } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const fullArgs = [...args]
    const proc = execFile(command, fullArgs, {
      timeout,
      env: safeEnv,
      maxBuffer: 1024 * 1024, // 1MB 输出限制
    }, (err, stdout, stderr) => {
      if (err) reject(err)
      else resolve({ stdout: stdout.toString(), stderr: stderr.toString() })
    })
    // 通过 stdin 传递 prompt
    if (proc.stdin) {
      proc.stdin.write(prompt.slice(0, 8000))
      proc.stdin.end()
    }
  })
  return stdout.trim()
}

export type RuntimeType = 'built-in' | 'hermes' | 'openclaw' | 'kimi-code' | 'minimax-code' | 'mimo-code' | 'atom-code' | 'mcp'

export interface RuntimeInfo {
  id: RuntimeType
  label: string
  description: string
  icon: string
  available: boolean // 是否已安装可用
  installHint?: string // 安装提示
  capabilities: string[]
}

export interface RuntimeMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface RuntimeOptions {
  model?: string
  temperature?: number
  maxTurns?: number // agent 循环最大轮次
  systemPrompt?: string
  // 运行时特有配置
  hermesProfile?: string // Hermes profile 名称
  openclawAgent?: string // OpenClaw agent 名称
  tools?: string[] // 可用工具列表
}

export interface RuntimeResult {
  content: string // 最终回复内容
  turns?: number // 执行轮次
  stoppedReason?: string // 停止原因
  toolsUsed?: string[] // 使用的工具
  raw?: unknown // 原始输出（调试用）
}

export interface RuntimeAdapter {
  info: RuntimeInfo
  execute(
    messages: RuntimeMessage[],
    options: RuntimeOptions
  ): Promise<RuntimeResult>
  healthCheck(): Promise<boolean>
}

// ====================================================
// 1. 内置 LLM 运行时
// ====================================================
class BuiltinRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'built-in',
    label: '内置运行时',
    description: '通用 OpenAI 兼容 LLM 运行时，支持任意 OpenAI 兼容模型（GLM/GPT/Claude/DeepSeek 等），需配置 API Key',
    icon: 'Cpu',
    available: true,
    capabilities: ['chat', 'markdown', 'a2ui', 'multi-model', 'openai-compatible'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const content = await chatCompletion(
      messages.map((m) => ({ role: m.role, content: m.content })),
      { model: options.model, temperature: options.temperature }
    )
    return {
      content,
      turns: 1,
      stoppedReason: 'completed',
    }
  }

  async healthCheck(): Promise<boolean> {
    return true
  }
}

// ====================================================
// 2. Hermes Agent CLI 运行时
// ====================================================
class HermesRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'hermes',
    label: 'Hermes Agent',
    description: 'NousResearch Hermes Agent 自改进运行时，内置技能学习循环、记忆、多平台消息',
    icon: 'Crown',
    available: false,
    installHint: 'curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash',
    capabilities: ['chat', 'skills', 'memory', 'tools', 'self-improving', 'mcp-client', 'multi-platform'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    // 构建 hermes CLI 调用
    const systemMsg = messages.find((m) => m.role === 'system')
    const userMsgs = messages.filter((m) => m.role !== 'system')
    const lastUser = userMsgs[userMsgs.length - 1]

    if (!lastUser) {
      return { content: '无用户消息', turns: 0, stoppedReason: 'no_input' }
    }

    // 构建 prompt（合并 system + 历史 + 最后用户消息）
    const promptParts: string[] = []
    if (systemMsg) promptParts.push(`[System]\n${systemMsg.content}`)
    const history = userMsgs.slice(0, -1)
    for (const m of history) {
      promptParts.push(`[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content}`)
    }
    promptParts.push(`[User]\n${lastUser.content}`)
    const prompt = promptParts.join('\n\n')

    // 调用 hermes CLI
    const args = [
      'hermes',
      options.hermesProfile ? `--profile ${options.hermesProfile}` : '',
      '--no-tui',
      '--max-turns', String(options.maxTurns || 8),
      `"${prompt.replace(/"/g, '\\"')}"`,
    ].filter(Boolean)

    try {
      const { stdout } = await execAsync(args.join(' '), {
        timeout: 120000,
        env: { ...process.env },
      })
      return {
        content: stdout.trim(),
        turns: options.maxTurns || 8,
        stoppedReason: 'completed',
        toolsUsed: [],
      }
    } catch (e) {
      const err = e as Error & { stderr?: string }
      return {
        content: `Hermes 运行时调用失败：${err.message}\n${err.stderr || ''}\n\n请确保已安装 Hermes Agent：${this.info.installHint}`,
        turns: 0,
        stoppedReason: 'error',
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('hermes')
    this.info.available = available
    return available
  }
}

// ====================================================
// 3. OpenClaw CLI 运行时
// ====================================================
class OpenClawRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'openclaw',
    label: 'OpenClaw',
    description: 'OpenClaw AI agent runtime，支持多模型(GPT-4o/Claude/Gemini/DeepSeek)、持久记忆、TaskFlows 工作流',
    icon: 'Network',
    available: false,
    installHint: 'npm install -g openclaw 或参考 https://docs.openclaw.ai',
    capabilities: ['chat', 'memory', 'tools', 'taskflows', 'multi-model', 'plugins', 'channels'],
  }

  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const systemMsg = messages.find((m) => m.role === 'system')
    const userMsgs = messages.filter((m) => m.role !== 'system')
    const lastUser = userMsgs[userMsgs.length - 1]

    if (!lastUser) {
      return { content: '无用户消息', turns: 0, stoppedReason: 'no_input' }
    }

    const promptParts: string[] = []
    if (systemMsg) promptParts.push(`[System]\n${systemMsg.content}`)
    const history = userMsgs.slice(0, -1)
    for (const m of history) {
      promptParts.push(`[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content}`)
    }
    promptParts.push(`[User]\n${lastUser.content}`)
    const prompt = promptParts.join('\n\n')

    const args = [
      'openclaw',
      options.openclawAgent ? `--agent ${options.openclawAgent}` : '',
      '--no-tui',
      '--max-turns', String(options.maxTurns || 8),
      `"${prompt.replace(/"/g, '\\"')}"`,
    ].filter(Boolean)

    try {
      const { stdout } = await execAsync(args.join(' '), {
        timeout: 120000,
        env: { ...process.env },
      })
      return {
        content: stdout.trim(),
        turns: options.maxTurns || 8,
        stoppedReason: 'completed',
        toolsUsed: [],
      }
    } catch (e) {
      const err = e as Error & { stderr?: string }
      return {
        content: `OpenClaw 运行时调用失败：${err.message}\n${err.stderr || ''}\n\n请确保已安装 OpenClaw：${this.info.installHint}`,
        turns: 0,
        stoppedReason: 'error',
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('openclaw')
    this.info.available = available
    return available
  }
}

// ====================================================
// 4. Kimi Code CLI 运行时（月之暗面）
// ====================================================
class KimiCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'kimi-code', label: 'Kimi Code',
    description: '月之暗面 Kimi Code CLI，终端 AI Agent，支持代码理解/修改/Shell 执行/搜索',
    icon: 'Search', available: false,
    installHint: 'npm install -g @anthropic-ai/kimi-cli 或参考 https://moonshotai.github.io/kimi-code/',
    capabilities: ['chat', 'coding', 'shell', 'search', 'agent', 'multi-model'],
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const prompt = buildPrompt(messages)
    try {
      const content = await execCLI('kimi', ['--prompt'], prompt, options.timeout)
      return { content, turns: 1, stoppedReason: 'completed' }
    } catch (e) {
      return { content: `Kimi Code 运行时调用失败：${(e as Error).message}\n\n安装：${this.info.installHint}`, turns: 0, stoppedReason: 'error' }
    }
  }
  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('kimi')
    this.info.available = available
    return available
  }
}

// ====================================================
// 5. MiniMax Code CLI 运行时（MiniMax MMX-CLI）
// ====================================================
class MiniMaxCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'minimax-code', label: 'MiniMax Code',
    description: 'MiniMax MMX-CLI 命令行 Agent 工具，支持视频生成/语音合成/音乐创作/编程',
    icon: 'Sparkles', available: false,
    installHint: 'npm install -g mmx-cli 或参考 https://platform.minimaxi.com/docs/token-plan/minimax-cli',
    capabilities: ['chat', 'coding', 'multimodal', 'video', 'audio', 'music', 'agent-team'],
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const prompt = buildPrompt(messages)
    try {
      const content = await execCLI('mmx', ['--prompt'], prompt, options.timeout)
      return { content, turns: 1, stoppedReason: 'completed' }
    } catch (e) {
      return { content: `MiniMax Code 运行时调用失败：${(e as Error).message}\n\n安装：${this.info.installHint}`, turns: 0, stoppedReason: 'error' }
    }
  }
  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('mmx')
    this.info.available = available
    return available
  }
}

// ====================================================
// 6. MiMo Code CLI 运行时（小米 MiMo Code）
// ====================================================
class MiMoCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'mimo-code', label: 'MiMo Code',
    description: '小米 MiMo Code 终端编程 Agent，MIT 开源，持久记忆/无限上下文/Agent 协同优化',
    icon: 'Cpu', available: false,
    installHint: '参考 https://mimo.xiaomi.com/mimocode/start 安装 MiMo Code',
    capabilities: ['chat', 'coding', 'memory', 'infinite-context', 'agent-collaboration', 'compose-mode', 'multi-model'],
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const prompt = buildPrompt(messages)
    try {
      const content = await execCLI('mimo', ['--prompt'], prompt, options.timeout)
      return { content, turns: 1, stoppedReason: 'completed' }
    } catch (e) {
      return { content: `MiMo Code 运行时调用失败：${(e as Error).message}\n\n安装：${this.info.installHint}`, turns: 0, stoppedReason: 'error' }
    }
  }
  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('mimo')
    this.info.available = available
    return available
  }
}

// ====================================================
// 7. AtomCode CLI 运行时（开源终端 AI 编码 Agent）
// ====================================================
class AtomCodeRuntime implements RuntimeAdapter {
  info: RuntimeInfo = {
    id: 'atom-code', label: 'AtomCode',
    description: '开源终端 AI 编码 Agent，Claude Code 替代品，支持任意 OpenAI 兼容 LLM',
    icon: 'Code2', available: false,
    installHint: '参考 https://atomcode.atomgit.com 安装 AtomCode',
    capabilities: ['chat', 'coding', 'self-verify', 'multi-model', 'openai-compatible', 'autonomous'],
  }
  async execute(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeResult> {
    const prompt = buildPrompt(messages)
    try {
      const content = await execCLI('atomcode', ['--prompt'], prompt, options.timeout)
      return { content, turns: 1, stoppedReason: 'completed' }
    } catch (e) {
      return { content: `AtomCode 运行时调用失败：${(e as Error).message}\n\n安装：${this.info.installHint}`, turns: 0, stoppedReason: 'error' }
    }
  }
  async healthCheck(): Promise<boolean> {
    const available = await detectCLI('atomcode')
    this.info.available = available
    return available
  }
}

// 辅助：从消息数组构建 prompt
function buildPrompt(messages: RuntimeMessage[]): string {
  const parts: string[] = []
  for (const m of messages) {
    const label = m.role === 'system' ? 'System' : m.role === 'user' ? 'User' : 'Assistant'
    parts.push(`[${label}]\n${m.content}`)
  }
  return parts.join('\n\n')
}

// ====================================================
// 运行时注册表
// ====================================================
const runtimes: Map<RuntimeType, RuntimeAdapter> = new Map()

export function registerRuntime(adapter: RuntimeAdapter) {
  runtimes.set(adapter.info.id, adapter)
}

export function getRuntime(type: RuntimeType): RuntimeAdapter | undefined {
  return runtimes.get(type)
}

export function listRuntimes(): RuntimeInfo[] {
  return Array.from(runtimes.values()).map((r) => r.info)
}

export async function checkAllRuntimes(): Promise<RuntimeInfo[]> {
  const adapters = Array.from(runtimes.values())
  await Promise.all(adapters.map((a) => a.healthCheck().catch(() => false)))
  return adapters.map((a) => a.info)
}

// 统一执行入口：根据 runtime 类型路由
export async function executeWithRuntime(
  runtime: RuntimeType,
  messages: RuntimeMessage[],
  options: RuntimeOptions
): Promise<RuntimeResult> {
  const adapter = runtimes.get(runtime)
  if (!adapter) {
    return {
      content: `运行时「${runtime}」未注册`,
      turns: 0,
      stoppedReason: 'runtime_not_found',
    }
  }
  return adapter.execute(messages, options)
}

// 注册默认运行时
registerRuntime(new BuiltinRuntime())
registerRuntime(new HermesRuntime())
registerRuntime(new OpenClawRuntime())
registerRuntime(new KimiCodeRuntime())
registerRuntime(new MiniMaxCodeRuntime())
registerRuntime(new MiMoCodeRuntime())
registerRuntime(new AtomCodeRuntime())
