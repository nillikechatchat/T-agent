// ====================================================
// 结构化日志模块
// 轻量级实现，接口兼容 pino，未来可无缝替换为 pino
// 特性：
// 1. JSON 结构化输出（便于 ELK/Loki 等日志系统采集）
// 2. 日志级别：trace/debug/info/warn/error/fatal
// 3. 请求追踪：每请求生成唯一 requestId，贯穿整个请求链路
// 4. 子日志器：支持附加上下文字段（userId/agentId 等）
// 5. 性能：生产环境默认 info，开发环境默认 debug
// 6. 客户端安全：async_hooks 仅在服务端动态加载，浏览器端降级为无上下文模式
// ====================================================

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
}

// 当前最低日志级别（环境变量控制）
const CURRENT_LEVEL: LogLevel = (process.env.LOG_LEVEL as LogLevel) ||
  (process.env.NODE_ENV === 'production' ? 'info' : 'debug')

// 请求上下文（AsyncLocalStorage 在 Node.js 中实现请求级隔离）
interface RequestContext {
  requestId: string
  userId?: string
  method?: string
  path?: string
}

// ====================================================
// 服务端专用的 AsyncLocalStorage（浏览器端降级为 null）
// 使用 eval('require') 绕过 Turbopack 静态分析，避免浏览器端构建失败
// ====================================================
type AsyncLocalStorageLike<T> = {
  run: <R>(store: T, callback: () => R) => R
  getStore: () => T | undefined
}

let requestContextStorage: AsyncLocalStorageLike<RequestContext> | null = null

if (typeof window === 'undefined') {
  // 仅服务端加载 async_hooks（Node.js 内置模块）
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const asyncHooksModule = (new Function('return require')())('async_hooks')
    requestContextStorage = new asyncHooksModule.AsyncLocalStorage()
  } catch {
    // 加载失败时降级为无上下文模式
  }
}

// 获取当前请求上下文
export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage?.getStore()
}

// 日志记录接口
interface LogRecord {
  level: LogLevel
  time: string
  msg: string
  requestId?: string
  userId?: string
  [key: string]: unknown
}

// 核心日志函数
function log(level: LogLevel, msg: string, data?: Record<string, unknown>): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[CURRENT_LEVEL]) return

  const ctx = getRequestContext()
  const record: LogRecord = {
    level,
    time: new Date().toISOString(),
    msg,
    requestId: ctx?.requestId,
    userId: ctx?.userId,
  }

  // 合并附加数据
  if (data) {
    for (const [k, v] of Object.entries(data)) {
      if (k !== 'level' && k !== 'time' && k !== 'msg') {
        record[k] = v
      }
    }
  }

  // 输出：生产环境 JSON，开发环境彩色文本
  if (process.env.NODE_ENV === 'production') {
    const output = JSON.stringify(record)
    if (level === 'error' || level === 'fatal') {
      if (typeof process !== 'undefined' && process.stderr) {
        process.stderr.write(output + '\n')
      } else {
        console.error(output)
      }
    } else {
      if (typeof process !== 'undefined' && process.stdout) {
        process.stdout.write(output + '\n')
      } else {
        console.log(output)
      }
    }
  } else {
    // 开发环境：彩色可读输出
    const colors: Record<LogLevel, string> = {
      trace: '\x1b[90m',
      debug: '\x1b[36m',
      info: '\x1b[32m',
      warn: '\x1b[33m',
      error: '\x1b[31m',
      fatal: '\x1b[35m',
    }
    const reset = '\x1b[0m'
    const color = colors[level]
    const time = record.time.slice(11, 19)
    const reqId = record.requestId ? ` [${record.requestId.slice(-8)}]` : ''
    const user = record.userId ? ` <${record.userId.slice(-6)}>` : ''
    const extra = data ? ' ' + Object.entries(data)
      .filter(([k]) => !['level', 'time', 'msg', 'requestId', 'userId'].includes(k))
      .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join(' ') : ''
    const line = `${color}[${time}]${reqId}${user} ${level.toUpperCase().padEnd(5)}${reset} ${msg}${color}${extra}${reset}`
    if (level === 'error' || level === 'fatal') {
      console.error(line)
    } else {
      console.log(line)
    }
  }
}

// ====================================================
// 日志器接口（兼容 pino 风格）
// ====================================================

export interface Logger {
  trace(msg: string, data?: Record<string, unknown>): void
  debug(msg: string, data?: Record<string, unknown>): void
  info(msg: string, data?: Record<string, unknown>): void
  warn(msg: string, data?: Record<string, unknown>): void
  error(msg: string, data?: Record<string, unknown>): void
  fatal(msg: string, data?: Record<string, unknown>): void
  // 创建子日志器（附加固定上下文字段）
  child(bindings: Record<string, unknown>): Logger
}

// 创建日志器
function createLogger(bindings: Record<string, unknown> = {}): Logger {
  return {
    trace: (msg, data) => log('trace', msg, { ...bindings, ...data }),
    debug: (msg, data) => log('debug', msg, { ...bindings, ...data }),
    info: (msg, data) => log('info', msg, { ...bindings, ...data }),
    warn: (msg, data) => log('warn', msg, { ...bindings, ...data }),
    error: (msg, data) => log('error', msg, { ...bindings, ...data }),
    fatal: (msg, data) => log('fatal', msg, { ...bindings, ...data }),
    child: (childBindings) => createLogger({ ...bindings, ...childBindings }),
  }
}

// 默认根日志器
export const logger = createLogger()

// 创建带上下文的命名日志器
export function createNamedLogger(name: string): Logger {
  return createLogger({ logger: name })
}
