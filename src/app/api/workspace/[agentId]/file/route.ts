import { NextRequest, NextResponse } from 'next/server'
import { promises as fs } from 'fs'
import path from 'path'
import { requireSession } from '@/lib/session-guard'
import {
  readFile,
  deleteFile,
  getWorkspacePath,
  validatePath,
} from '@/lib/workspace'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { logger } from '@/lib/logger'
import { checkWorkspaceQueryParamPath } from '@/lib/workspace-input'

export const dynamic = 'force-dynamic'

// 图片扩展名集合（小写）
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'])

// 根据扩展名推断图片 MIME 类型
function getImageMime(ext: string): string {
  switch (ext) {
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.gif':
      return 'image/gif'
    case '.svg':
      return 'image/svg+xml'
    case '.webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

// GET /api/workspace/[agentId]/file?path=xxx — 读取文件内容
// GET /api/workspace/[agentId]/file?path=xxx&download=1 — 下载文件（返回二进制流）
// 文本文件返回 { content, type: 'text' }
// 图片文件返回 { content: base64, type: 'image', mime }
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ agentId: string }> },
) {
  // 鉴权：必须登录
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { agentId } = await params
    if (!await requireAgentAccess(agentId, session)) {
      return NextResponse.json({ error: '未找到' }, { status: 404 })
    }
    const { searchParams } = new URL(req.url)
    const filePath = searchParams.get('path')
    const wantDownload = searchParams.get('download') === '1'

    const pathCheck = checkWorkspaceQueryParamPath(filePath)
    if (!pathCheck.ok) {
      return NextResponse.json({ error: pathCheck.error }, { status: 400 })
    }
    const safePath = pathCheck.path

    // 下载模式：直接返回文件二进制流（含所有文件类型）
    if (wantDownload) {
      if (!validatePath(safePath)) {
        return NextResponse.json({ error: '非法的文件路径' }, { status: 400 })
      }
      const workspacePath = getWorkspacePath(agentId)
      const fullPath = path.join(workspacePath, safePath)
      try {
        const buffer = await fs.readFile(fullPath)
        const fileName = path.basename(safePath)
        // 推断 MIME（未知类型用通用二进制）
        const mime = getImageMime(path.extname(safePath).toLowerCase())
        // RFC 5987 编码文件名，支持中文等非 ASCII 字符
        const encodedName = encodeURIComponent(fileName)
        return new NextResponse(buffer, {
          status: 200,
          headers: {
            'Content-Type': mime || 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${fileName}"; filename*=UTF-8''${encodedName}`,
            'Content-Length': String(buffer.length),
          },
        })
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
          return NextResponse.json({ error: '文件不存在' }, { status: 404 })
        }
        throw e
      }
    }

    // 获取文件扩展名（小写）
    const ext = path.extname(safePath).toLowerCase()

    // 图片文件：读取为 base64 返回
    if (IMAGE_EXTENSIONS.has(ext)) {
      // 校验路径安全性
      if (!validatePath(safePath)) {
        return NextResponse.json({ error: '非法的文件路径' }, { status: 400 })
      }
      const workspacePath = getWorkspacePath(agentId)
      const fullPath = path.join(workspacePath, safePath)
      try {
        const buffer = await fs.readFile(fullPath)
        const base64 = buffer.toString('base64')
        return NextResponse.json({
          content: base64,
          type: 'image',
          mime: getImageMime(ext),
        })
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
          return NextResponse.json({ error: '文件不存在' }, { status: 404 })
        }
        throw e
      }
    }

    // 文本文件：使用 workspace.readFile 读取（自带路径校验与符号链接防护）
    const content = await readFile(agentId, safePath)
    return NextResponse.json({ content, type: 'text' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('非法')) {
      return NextResponse.json({ error: '非法的文件路径' }, { status: 400 })
    }
    if (msg.includes('ENOENT')) {
      return NextResponse.json({ error: '文件不存在' }, { status: 404 })
    }
    logger.error('工作空间读取失败', { error: msg })
    return NextResponse.json({ error: '读取文件失败' }, { status: 500 })
  }
}

// DELETE /api/workspace/[agentId]/file?path=xxx — 删除文件
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ agentId: string }> },
) {
  // 鉴权：必须登录
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { agentId } = await params
    if (!await requireAgentWriteAccess(agentId, session)) {
      return NextResponse.json({ error: '未找到' }, { status: 404 })
    }
    const { searchParams } = new URL(req.url)
    const filePath = searchParams.get('path')

    const pathCheck = checkWorkspaceQueryParamPath(filePath)
    if (!pathCheck.ok) {
      return NextResponse.json({ error: pathCheck.error }, { status: 400 })
    }

    // 删除文件（文件不存在视为删除成功）
    await deleteFile(agentId, pathCheck.path)
    return NextResponse.json({ ok: true })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('非法')) {
      return NextResponse.json({ error: '非法的文件路径' }, { status: 400 })
    }
    logger.error('工作空间删除失败', { error: msg })
    return NextResponse.json({ error: '删除文件失败' }, { status: 500 })
  }
}
