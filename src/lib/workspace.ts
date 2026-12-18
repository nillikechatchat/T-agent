// ====================================================
// Agent 独立工作区（Workspace）
// 借鉴 QwenPaw 的 Workspace 设计
// 每个 Agent 拥有独立的工作目录，包含：
// - skills/   技能文件
// - memory/   记忆文件
// - output/   输出产物
// - tools/    工具脚本
// 安全：所有相对路径均经过校验，禁止路径穿越
// ====================================================

import { promises as fs } from 'fs'
import path from 'path'

// 工作区信息
export interface WorkspaceInfo {
  agentId: string
  path: string
  exists: boolean
  files: string[]
  sizeBytes: number
}

// 工作区子目录结构
const WORKSPACE_SUBDIRS = ['skills', 'memory', 'output', 'tools'] as const

function isPathWithin(parentPath: string, targetPath: string): boolean {
  const relative = path.relative(parentPath, targetPath)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

/**
 * 获取 Agent 工作区根路径
 * 位于项目根目录下的 workspaces/{agentId}
 */
export function getWorkspacePath(agentId: string): string {
  const workspacesRoot = path.resolve(process.cwd(), 'workspaces')
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(agentId)) {
    throw new Error('非法的智能体工作区标识')
  }
  const workspacePath = path.resolve(workspacesRoot, agentId)
  if (!isPathWithin(workspacesRoot, workspacePath)) {
    throw new Error('非法的工作区路径')
  }
  return workspacePath
}

/**
 * 校验相对路径安全性
 * 不允许 .. 路径穿越，不允许绝对路径
 */
export function validatePath(relativePath: string): boolean {
  if (!relativePath || relativePath.trim() === '') return false
  // 不允许 .. 路径穿越
  if (relativePath.includes('..')) return false
  // 不允许绝对路径（Unix / 和 Windows C:\）
  if (path.isAbsolute(relativePath)) return false
  // 检查 Windows 盘符前缀（如 C:、D:）
  if (/^[a-zA-Z]:[\\/]/.test(relativePath)) return false
  // 规范化后再次检查（防止 /.. 等变体）
  const normalized = path.normalize(relativePath)
  if (normalized === '..' || normalized.startsWith(`..${path.sep}`)) return false
  return true
}

/**
 * 初始化工作区目录结构
 * 创建 skills/ memory/ output/ tools/ 四个子目录
 * @returns 工作区根路径
 */
export async function initWorkspace(agentId: string): Promise<string> {
  const workspacePath = getWorkspacePath(agentId)
  // 创建根目录及所有子目录
  await fs.mkdir(workspacePath, { recursive: true })
  for (const subdir of WORKSPACE_SUBDIRS) {
    await fs.mkdir(path.join(workspacePath, subdir), { recursive: true })
  }
  return workspacePath
}

/**
 * 递归计算目录大小（字节）
 */
async function calcDirSize(dirPath: string): Promise<number> {
  let totalSize = 0
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        totalSize += await calcDirSize(fullPath)
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath)
        totalSize += stat.size
      }
    }
  } catch {
    // 目录不存在或读取失败，返回 0
  }
  return totalSize
}

/**
 * 递归列出目录下所有文件（相对路径）
 */
async function listAllFiles(dirPath: string, basePath: string): Promise<string[]> {
  const files: string[] = []
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      const relPath = path.relative(basePath, fullPath)
      if (entry.isDirectory()) {
        files.push(...(await listAllFiles(fullPath, basePath)))
      } else if (entry.isFile()) {
        files.push(relPath)
      }
    }
  } catch {
    // 目录不存在或读取失败，返回空
  }
  return files
}

/**
 * 获取工作区信息
 */
export async function getWorkspaceInfo(agentId: string): Promise<WorkspaceInfo> {
  const workspacePath = getWorkspacePath(agentId)
  let exists = false
  let files: string[] = []
  let sizeBytes = 0

  try {
    const stat = await fs.stat(workspacePath)
    if (stat.isDirectory()) {
      exists = true
      files = await listAllFiles(workspacePath, workspacePath)
      sizeBytes = await calcDirSize(workspacePath)
    }
  } catch {
    exists = false
  }

  return {
    agentId,
    path: workspacePath,
    exists,
    files,
    sizeBytes,
  }
}

/**
 * 列出工作区文件
 * @param subdir 可选子目录（如 'output'），为空则列出整个工作区
 */
export async function listFiles(agentId: string, subdir?: string): Promise<string[]> {
  const workspacePath = getWorkspacePath(agentId)
  const targetPath = subdir ? path.join(workspacePath, subdir) : workspacePath

  // 校验子目录路径
  if (subdir && !validatePath(subdir)) {
    throw new Error(`非法的子目录路径: ${subdir}`)
  }

  return listAllFiles(targetPath, workspacePath)
}

/**
 * 符号链接防护：解析实际路径，确保仍在工作区目录内
 * 防止通过符号链接读取/写入工作区外的文件
 */
async function assertPathWithinWorkspace(fullPath: string, workspacePath: string): Promise<void> {
  try {
    const realPath = await fs.realpath(fullPath)
    const realWorkspace = await fs.realpath(workspacePath)
    if (!isPathWithin(realWorkspace, realPath)) {
      throw new Error(`路径越界：解析后的路径不在工作区内`)
    }
  } catch (e) {
    // 文件不存在时（首次写入），检查父目录
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      const parentDir = path.dirname(fullPath)
      try {
        const realParent = await fs.realpath(parentDir)
        const realWorkspace = await fs.realpath(workspacePath)
        if (!isPathWithin(realWorkspace, realParent)) {
          throw new Error(`路径越界：父目录不在工作区内`)
        }
      } catch {
        // 父目录也不存在，允许创建（validatePath 已确保无 .. 穿越）
      }
    } else if ((e as Error).message?.includes('路径越界')) {
      throw e
    }
    // 其他错误（如权限问题）允许通过，由后续操作处理
  }
}

/**
 * 读取工作区文件
 * @param relativePath 相对于工作区根目录的路径
 */
export async function readFile(agentId: string, relativePath: string): Promise<string> {
  if (!validatePath(relativePath)) {
    throw new Error(`非法的文件路径: ${relativePath}`)
  }
  const workspacePath = getWorkspacePath(agentId)
  const fullPath = path.join(workspacePath, relativePath)
  // 符号链接防护：解析实际路径，确保仍在工作区内
  await assertPathWithinWorkspace(fullPath, workspacePath)
  return fs.readFile(fullPath, 'utf-8')
}

/**
 * 写入工作区文件（自动创建父目录）
 * @param relativePath 相对于工作区根目录的路径
 * @param content 文件内容
 */
export async function writeFile(
  agentId: string,
  relativePath: string,
  content: string
): Promise<void> {
  if (!validatePath(relativePath)) {
    throw new Error(`非法的文件路径: ${relativePath}`)
  }
  const workspacePath = getWorkspacePath(agentId)
  const fullPath = path.join(workspacePath, relativePath)
  // 符号链接防护
  await assertPathWithinWorkspace(fullPath, workspacePath)
  // 确保父目录存在
  await fs.mkdir(path.dirname(fullPath), { recursive: true })
  await fs.writeFile(fullPath, content, 'utf-8')
}

/**
 * 删除工作区文件
 * @param relativePath 相对于工作区根目录的路径
 */
export async function deleteFile(agentId: string, relativePath: string): Promise<void> {
  if (!validatePath(relativePath)) {
    throw new Error(`非法的文件路径: ${relativePath}`)
  }
  const workspacePath = getWorkspacePath(agentId)
  const fullPath = path.join(workspacePath, relativePath)
  // 符号链接防护
  await assertPathWithinWorkspace(fullPath, workspacePath)
  try {
    await fs.unlink(fullPath)
  } catch (e) {
    // 文件不存在视为删除成功
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}

/**
 * 清空工作区（删除整个目录并重新创建空结构）
 */
export async function clearWorkspace(agentId: string): Promise<void> {
  const workspacePath = getWorkspacePath(agentId)
  try {
    await fs.rm(workspacePath, { recursive: true, force: true })
  } catch {
    // 删除失败则忽略，后续 init 会重建
  }
  await initWorkspace(agentId)
}

/**
 * 确保工作区存在，不存在则创建
 * @returns 工作区根路径
 */
export async function ensureWorkspace(agentId: string): Promise<string> {
  const workspacePath = getWorkspacePath(agentId)
  try {
    await fs.stat(workspacePath)
    // 已存在，检查子目录是否完整
    for (const subdir of WORKSPACE_SUBDIRS) {
      await fs.mkdir(path.join(workspacePath, subdir), { recursive: true })
    }
    return workspacePath
  } catch {
    // 不存在，初始化
    return initWorkspace(agentId)
  }
}
