import { NextRequest, NextResponse } from 'next/server'
import { writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { validateUploadedFile } from '@/lib/security'
import { requireSession } from '@/lib/session-guard'
import { rateLimit } from '@/lib/rate-limit'
import { logger } from '@/lib/logger'
import { MAX_FILE_SIZE, MAX_FILE_SIZE_LABEL } from '@/lib/constants'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    // 限流：上传会写磁盘，按用户限制频率避免被用来耗尽存储
    const limited = await rateLimit(`chat-upload:${session.userId}`, { max: 20, windowMs: 60_000 })
    if (limited) return limited

    const multipartBudget = MAX_FILE_SIZE + 64 * 1024
    const declaredLength = Number(req.headers.get('content-length') || 0)
    if (Number.isFinite(declaredLength) && declaredLength > multipartBudget) {
      return NextResponse.json(
        { error: `文件过大（最大 ${MAX_FILE_SIZE_LABEL}）` },
        { status: 413 },
      )
    }

    let formData: FormData
    try {
      formData = await req.formData()
    } catch {
      return NextResponse.json(
        { error: `文件过大或格式错误（最大 ${MAX_FILE_SIZE_LABEL}）` },
        { status: 413 },
      )
    }
    const file = formData.get('file') as File | null
    if (!file) {
      return NextResponse.json({ error: '未找到文件' }, { status: 400 })
    }

    // 安全验证
    const validation = validateUploadedFile(file.name, file.size, file.type)
    if (!validation.valid) {
      return NextResponse.json({ error: validation.reason || '文件验证失败' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const fileName = path.basename(file.name) // 防止路径穿越
    const fileType = file.type
    const fileExt = path.extname(fileName).toLowerCase()
    // 落盘名只保留安全字符：原文件名可能包含 Windows 非法字符（: * ? " < > |）导致写入失败
    const safeStem = path.basename(fileName, path.extname(fileName))
      .replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 80) || 'file'
    const safeExt = /^\.[a-z0-9]{1,10}$/i.test(fileExt) ? fileExt : ''

    const uploadDir = path.join(process.cwd(), 'upload', 'chat')
    if (!existsSync(uploadDir)) {
      await mkdir(uploadDir, { recursive: true })
    }
    // 用「时间戳 + 随机串」命名：同一毫秒内的两次上传此前会互相覆盖
    const storedName = `${Date.now()}_${randomBytes(4).toString('hex')}_${safeStem}${safeExt}`
    const filePath = path.join(uploadDir, storedName)
    await writeFile(filePath, buffer)

    let textContent = ''
    const textExts = ['.txt', '.md', '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml', '.js', '.ts', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.sh', '.sql', '.html', '.css']
    if (textExts.includes(fileExt) || fileType.startsWith('text/')) {
      textContent = buffer.toString('utf-8').slice(0, 50000)
    }

    return NextResponse.json({
      ok: true,
      file: {
        name: fileName,
        type: fileType,
        size: file.size,
        ext: fileExt,
        storedName,
      },
      textContent,
      isText: textContent.length > 0,
      isImage: fileType.startsWith('image/'),
      isPdf: fileType === 'application/pdf',
      message: textContent
        ? `已上传文件「${fileName}」（${(file.size / 1024).toFixed(1)}KB），内容已提取。`
        : `已上传文件「${fileName}」（${(file.size / 1024).toFixed(1)}KB）。`,
    })
  } catch (e) {
    logger.error('聊天文件上传失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '文件上传失败，请稍后重试' }, { status: 500 })
  }
}
