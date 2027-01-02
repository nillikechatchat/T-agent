// 聊天输入长度边界：单聊与群聊共用同一上限，避免前端/后端口径不一致。
export const MAX_CHAT_MESSAGE_LENGTH = 32_000

/** 超长输入的提示文案，前端与服务端保持一致。 */
export const CHAT_MESSAGE_TOO_LONG_MESSAGE = `消息过长（上限 ${MAX_CHAT_MESSAGE_LENGTH} 字符），请拆分后重试`
