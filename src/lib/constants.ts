// ====================================================
// 全局常量集中管理
// 所有硬编码的模型 ID、token 限制、文件大小等约束统一在此定义
// 引用方式：import { FALLBACK_MODEL, MAX_TOKENS } from '@/lib/constants'
// ====================================================

/**
 * 默认回退模型 ID
 * 为空字符串表示未配置，由 resolveModel() 抛错引导用户到
 * 「设置 → 通用设置 → 默认模型」或「设置 → 自定义服务商」中配置。
 */
export const FALLBACK_MODEL = ''

/**
 * LLM 单次回复最大 token 数
 * 用于控制成本和防止输出失控
 * 应用于 chatCompletion / streamChatCompletion 的 max_tokens 参数
 */
export const MAX_TOKENS = 4096

/**
 * 文件上传最大大小（字节）
 * 知识库、工作空间等上传场景的后端强制限制
 * 5MB
 */
export const MAX_FILE_SIZE = 5 * 1024 * 1024

/**
 * 文件上传最大大小（人类可读）
 */
export const MAX_FILE_SIZE_LABEL = '5MB'

/**
 * 群聊上下文窗口：最近 N 条消息注入 LLM
 * 从 20 提升到 40，让智能体看到更完整的群聊上下文，增强"共享会话"体感
 */
export const CONTEXT_WINDOW = 40

/**
 * 群聊链式 @ 触发最大深度（防止死循环）
 */
export const MAX_MENTION_CHAIN = 5

/**
 * 群聊单次回复最大智能体数
 */
export const MAX_REPLY_AGENTS = 10

/**
 * 速率限制：聊天每用户每分钟最大消息数
 */
export const RATE_LIMIT_CHAT_PER_MIN = 20

/**
 * 超时配置（毫秒）
 * 统一集中管理，避免各业务文件硬编码不一致
 */
export const TIMEOUT = {
  LLM_NON_STREAM: 120_000,        // 非流式 LLM 调用
  LLM_STREAM: 300_000,            // 流式 LLM 调用
  MCP: 30_000,                    // MCP 工具调用
  SHELL: 30_000,                  // shell 工具执行
  WEB_FETCH: 15_000,              // 网页抓取
  CLI_DEFAULT: 120_000,           // CLI 运行时默认
  CLI_OPENCLAW: 180_000,          // OpenClaw/Kimi/MiniMax/MiMo 运行时
  CLI_ATOMCODE: 300_000,          // AtomCode 运行时
  UPLOAD: 30_000,                 // 文件上传
  CHAT_TOOLS: 60_000,             // 对话工具调用
} as const

/**
 * 应用版本号（与 CHANGELOG.md 保持同步）
 */
export const APP_VERSION = '8.0.10'
