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

// 生成唯一请求 ID
export function generateRequestId(): string {
  const timestamp = Date.now().toString(36)
  const random = Math.random().toString(36).slice(2, 10)
  return `req-${timestamp}-${random}`
}

// 设置请求上下文（在 API 路由入口调用）
export function runWithRequestContext<T>(
  context: RequestContext,
  fn: () => T
): T {
  if (requestContextStorage) {
    return requestContextStorage.run(context, fn)
  }
  // 浏览器端降级：直接执行
  return fn()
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

// ====================================================
// 请求追踪中间件（用于 API 路由）
// 仅在服务端有效；使用类型导入避免浏览器端加载 next/server
// ====================================================
import type { NextRequest, NextResponse } from 'next/server'

/**
 * 请求追踪包装器
 * 包装 API 路由处理函数，自动：
 * 1. 生成 requestId
 * 2. 注入到 AsyncLocalStorage（贯穿整个请求链路）
 * 3. 记录请求开始/结束日志
 * 4. 在响应头中返回 X-Request-Id
 */
export function withRequestTracking<T extends (...args: never[]) => Promise<unknown>>(
  handler: T,
  options?: { name?: string }
): T {
  return (async (...args: Parameters<T>) => {
    const req = args[0] as NextRequest & {
      headers: { get: (n: string) => string | null }
      method: string
      url: string
      nextUrl?: { pathname: string }
    }
    const requestId = req.headers.get('x-request-id') || generateRequestId()
    const method = req.method
    const path = req.nextUrl?.pathname || new URL(req.url).pathname
    const start = Date.now()

    const context: RequestContext = { requestId, method, path }

    return runWithRequestContext(context, async () => {
      logger.info('请求开始', {
        method,
        path,
        requestId,
        name: options?.name,
      })

      try {
        const result = await handler(...args)

        const duration = Date.now() - start
        logger.info('请求完成', { method, path, duration, status: 'ok' })

        // 在响应头中添加 requestId（鸭子类型检查，避免运行时依赖 next/server）
        const res = result as NextResponse & { headers?: { set: (n: string, v: string) => void } }
        if (res && typeof res.headers === 'object' && typeof res.headers.set === 'function') {
          res.headers.set('X-Request-Id', requestId)
        }
        return result
      } catch (e) {
        const duration = Date.now() - start
        logger.error('请求失败', {
          method,
          path,
          duration,
          error: (e as Error).message,
          stack: (e as Error).stack,
        })
        throw e
      }
    })
  }) as T
}
