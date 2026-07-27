// ====================================================
// A2A v1.0 协议类型定义
// 兼容 Google A2A 规范：Agent Card + Task 生命周期
// ====================================================

export interface AgentCard {
  name: string
  description: string
  url: string
  version: string
  provider?: {
    organization: string
    url?: string
  }
  capabilities: {
    streaming: boolean
    pushNotifications: boolean
    stateTransitionHistory: boolean
  }
  skills: Array<{
    id: string
    name: string
    description: string
    tags: string[]
    examples?: string[]
    inputModes?: string[]
    outputModes?: string[]
  }>
  defaultInputModes: string[]
  defaultOutputModes: string[]
}

export interface A2ATask {
  id: string
  sessionId?: string
  contextId?: string
  status: A2ATaskState
  history?: A2AMessage[]
  artifacts?: A2AArtifact[]
  metadata?: Record<string, unknown>
}

export interface A2AMessage {
  messageId: string
  role: 'user' | 'agent'
  parts: Array<{
    type: 'text' | 'file' | 'data'
    text?: string
    file?: { name: string; mimeType?: string; bytes?: string }
    data?: Record<string, unknown>
  }>
  metadata?: Record<string, unknown>
}

export interface A2AArtifact {
  artifactId: string
  name: string
  description?: string
  parts: A2AMessage['parts']
  metadata?: Record<string, unknown>
}

export type A2ATaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'rejected'
  | 'unknown'

export interface A2ATaskStatus {
  taskId: string
  state: A2ATaskState
  message?: {
    messageId: string
    role: 'agent'
    parts: A2AMessage['parts']
  }
  timestamp: string
}

export interface A2ATaskHandle {
  id: string
  status: A2ATaskState
}

export interface A2ATaskSendParams {
  id?: string
  sessionId?: string
  message: A2AMessage
  acceptedOutputModes?: string[]
  metadata?: Record<string, unknown>
}

export interface A2AEvent {
  type: 'task_state' | 'message' | 'artifact' | 'error'
  taskId?: string
  state?: A2ATaskState
  message?: A2AMessage
  artifact?: A2AArtifact
  error?: string
}
