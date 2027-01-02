import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { listFiles, writeFile, ensureWorkspace } from '@/lib/workspace'
import { MAX_FILE_SIZE, MAX_FILE_SIZE_LABEL } from '@/lib/constants'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'
import { checkWorkspaceContent, checkWorkspacePath } from '@/lib/workspace-input'

export const dynamic = 'force-dynamic'

// GET /api/workspace/[agentId] — 列出指定智能体工作空间的文件列表
// query: ?subdir=xxx 可选子目录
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
    const rawSubdir = searchParams.get('subdir')
    const subdir = rawSubdir ? checkWorkspacePath(rawSubdir) : undefined
    if (subdir && !subdir.ok) {
      return NextResponse.json({ error: subdir.error }, { status: 400 })
    }

    // 确保工作区存在（不存在则创建空结构）
    await ensureWorkspace(agentId)

    const files = await listFiles(agentId, subdir?.ok ? subdir.path : undefined)
    return NextResponse.json({ files })
  } catch (e) {
    logger.error('工作空间操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工作空间操作失败' }, { status: 500 })
  }
}

// POST /api/workspace/[agentId] — 写入/创建文件
// body: { path: string, content: string }
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ agentId: string }> },
) {
  // 鉴权：必须登录
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 检查文件大小（请求体过大时提前拒绝，避免无谓解析）
  const contentLength = req.headers.get('content-length')
  if (contentLength && parseInt(contentLength) > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: `文件大小超过限制（最大 ${MAX_FILE_SIZE_LABEL}）` },
      { status: 413 },
    )
  }

  try {
    const { agentId } = await params
    if (!await requireAgentWriteAccess(agentId, session)) {
      return NextResponse.json({ error: '未找到' }, { status: 404 })
    }
    const parsed = await readJsonBody<{ path?: unknown; content?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    // 参数校验
    if (!body.path || typeof body.path !== 'string') {
      return NextResponse.json({ error: 'path 必填' }, { status: 400 })
    }
    const pathCheck = checkWorkspacePath(body.path)
    if (!pathCheck.ok) {
      return NextResponse.json({ error: pathCheck.error }, { status: 400 })
    }
    const contentCheck = checkWorkspaceContent(body.content)
    if (!contentCheck.ok) {
      return NextResponse.json({ error: contentCheck.error }, { status: 400 })
    }

    // 确保工作区存在
    await ensureWorkspace(agentId)
    // 写入文件（自动创建父目录）
    await writeFile(agentId, pathCheck.path, contentCheck.content)

    return NextResponse.json({ ok: true, path: pathCheck.path })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // 非法路径返回 400
    if (msg.includes('非法')) {
      return NextResponse.json({ error: '非法的文件路径' }, { status: 400 })
    }
    logger.error('工作空间写入失败', { error: msg })
    return NextResponse.json({ error: '工作空间写入失败' }, { status: 500 })
  }
}
