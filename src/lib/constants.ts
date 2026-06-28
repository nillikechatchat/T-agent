// ====================================================
// 全局常量集中管理
// 所有硬编码的模型 ID、token 限制、文件大小等约束统一在此定义
// 引用方式：import { FALLBACK_MODEL, MAX_TOKENS } from '@/lib/constants'
// ====================================================

/**
 * 默认回退模型 ID
 * 当智能体未配置模型、或模型配置无效时使用此模型。
 * 默认指向 Hermes 自动维护的智谱自定义服务商。
 */
export const HERMES_ZHIPU_PROVIDER_ID = 'hermes-zhipu'
export const HERMES_ZHIPU_MODEL_ID = 'glm-4.6'
export const FALLBACK_MODEL = `custom:${HERMES_ZHIPU_PROVIDER_ID}:${HERMES_ZHIPU_MODEL_ID}`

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
 * 应用版本号（与 CHANGELOG.md 保持同步）
 */
export const APP_VERSION = '7.8.0'
