// ====================================================
// 工作空间文件输入边界
//
// 消费方：/api/workspace/[agentId]（POST）、/api/workspace/[agentId]/file（GET/DELETE）
// 目标：在读取磁盘前拒绝超长路径、空目录段、控制字符与超大内容，
//       与 MAX_FILE_SIZE 口径一致，避免代码块「保存到工作空间」静默失败。
// ====================================================

import { MAX_FILE_SIZE, MAX_FILE_SIZE_LABEL } from '@/lib/constants'

/** 相对路径最大字符数（深层目录仍够用） */
export const MAX_WORKSPACE_PATH_LENGTH = 512
/** 单个路径段最大字符数 */
export const MAX_WORKSPACE_PATH_SEGMENT_LENGTH = 128
/** 工作区文本内容上限（UTF-16 长度近似） */
export const MAX_WORKSPACE_CONTENT_LENGTH = MAX_FILE_SIZE
export const MAX_WORKSPACE_CONTENT_LABEL = MAX_FILE_SIZE_LABEL

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/

export type WorkspacePathCheckResult =
  | { ok: true; path: string }
  | { ok: false; error: string }

function rejectIfInvalidPathShape(raw: string): string | null {
  if (!raw || raw.trim() === '') return 'path 必填'
  if (raw.length > MAX_WORKSPACE_PATH_LENGTH) {
    return `path 过长（上限 ${MAX_WORKSPACE_PATH_LENGTH} 字符）`
  }
  if (CONTROL_CHAR_PATTERN.test(raw)) {
    return 'path 含非法控制字符'
  }
  return null
}

/**
 * 校验工作区相对路径长度与字符集。
 * 不重复 validatePath 的穿越规则，只做请求边界；深层路径仍由文件系统层兜底。
 */
export function checkWorkspacePath(raw: unknown): WorkspacePathCheckResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'path 必须是字符串' }
  }
  const trimmed = raw.trim()
  const shapeError = rejectIfInvalidPathShape(trimmed)
  if (shapeError) return { ok: false, error: shapeError }

  const segments = trimmed.split(/[\\/]+/).filter((segment) => segment.length > 0)
  if (segments.length === 0) {
    return { ok: false, error: 'path 必填' }
  }
  for (const segment of segments) {
    if (segment.length > MAX_WORKSPACE_PATH_SEGMENT_LENGTH) {
      return { ok: false, error: `path 分段过长（上限 ${MAX_WORKSPACE_PATH_SEGMENT_LENGTH} 字符）` }
    }
    if (segment === '.' || segment === '..') {
      return { ok: false, error: 'path 含非法相对段' }
    }
  }
  return { ok: true, path: trimmed }
}

export type WorkspaceContentCheckResult =
  | { ok: true; content: string }
  | { ok: false; error: string }

/** 写入工作空间的文件内容上限校验。 */
export function checkWorkspaceContent(raw: unknown): WorkspaceContentCheckResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'content 必须为字符串' }
  }
  if (raw.length > MAX_WORKSPACE_CONTENT_LENGTH) {
    return {
      ok: false,
      error: `content 超过限制（最大 ${MAX_WORKSPACE_CONTENT_LABEL}）`,
    }
  }
  return { ok: true, content: raw }
}

/** 读取/删除文件查询参数 path 的边界校验。 */
export function checkWorkspaceQueryParamPath(raw: string | null): WorkspacePathCheckResult {
  if (raw === null || raw === '') {
    return { ok: false, error: 'path 查询参数必填' }
  }
  return checkWorkspacePath(raw)
}
