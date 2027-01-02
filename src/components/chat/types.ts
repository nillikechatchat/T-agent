// 聊天视图共享类型定义

export interface Agent {
  id: string
  name: string
  description: string
  type: string
  systemPrompt: string
  model?: string
  temperature: number
  status: string
}

export interface Conversation {
  id: string
  title: string
  agentId: string
  pinned?: boolean
  createdAt: string
  updatedAt: string
  agent?: Agent
  _count?: { messages: number }
  messages?: Array<{ id: string; role: string; content: string; createdAt: string }>
}

export interface Message {
  id: string
  role: string
  content: string
  thinking?: string
  tokens?: number
  createdAt: string
  isStreaming?: boolean
  toolCalls?: Array<{
    tool: string
    args: Record<string, unknown>
    result?: unknown
    callId?: string // 工具调用 ID（关联「工具开始」与「工具结果」两个流式阶段）
  }>
  truncated?: boolean // 回复是否被截断
}

// ---------- 群聊类型 ----------
export interface GroupAgent {
  id: string
  name: string
  type: string
  avatar: string | null
  status: string
}

export interface GroupConversation {
  id: string
  title: string
  description: string
  agentIds: string[]
  agents: GroupAgent[]
  createdBy: string
  matrixRoomId: string
  messageCount: number
  createdAt: string
  updatedAt: string
  lastMessage: {
    id: string
    role: string
    content: string
    agentId: string
    agentName: string
    createdAt: string
  } | null
}

export interface GroupMessage {
  id: string
  groupConversationId: string
  role: string
  content: string
  thinking?: string
  agentId: string
  agentName: string
  tokens: number
  createdAt: string
  status?: 'success' | 'failed'
  error?: string
  isStreaming?: boolean
  toolCalls?: Array<{
    tool: string
    args: Record<string, unknown>
    result?: unknown
    callId?: string // 工具调用 ID（关联「工具开始」与「工具结果」两个流式阶段）
  }>
  truncated?: boolean // 回复是否被截断
}

// ---------- @ 提及相关类型 ----------
export interface MentionableWorkflow {
  id: string
  name: string
  description: string
  nodeCount: number
  type: 'workflow'
}

export interface MentionableAgent {
  id: string
  name: string
  type: string
  description: string
  kind: 'agent'
}

export interface Mentionable {
  workflows: MentionableWorkflow[]
  agents: MentionableAgent[]
}

// @ 提及候选（统一形态，nodeCount 在智能体候选下可能不存在）
export interface MentionCandidate {
  id: string
  name: string
  description: string
  nodeCount?: number
  kind: 'workflow' | 'agent'
}

// 已上传文件
export interface UploadedFile {
  name: string
  size: number
  content: string
  /** 图片附件的前端预览地址（object URL），仅用于本地展示，不上传也不持久化 */
  previewUrl?: string
  isImage?: boolean
}
