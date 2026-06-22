import { NextRequest, NextResponse } from 'next/server'
import { writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// 文件上传：支持文本/图片/PDF，返回内容供对话使用
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData()
    const file = formData.get('file') as File | null
    if (!file) {
      return NextResponse.json({ error: '未找到文件' }, { status: 400 })
    }

    // 限制文件大小 10MB
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: '文件大小不能超过 10MB' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const fileName = file.name
    const fileType = file.type
    const fileExt = path.extname(fileName).toLowerCase()

    // 保存到临时目录
    const uploadDir = path.join(process.cwd(), 'upload', 'chat')
    if (!existsSync(uploadDir)) {
      await mkdir(uploadDir, { recursive: true })
    }
    const filePath = path.join(uploadDir, `${Date.now()}_${fileName}`)
    await writeFile(filePath, buffer)

    // 读取文件内容（仅文本类）
    let textContent = ''
    const textExts = ['.txt', '.md', '.json', '.csv', '.tsv', '.xml', '.yaml', '.yml', '.js', '.ts', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.sh', '.sql', '.html', '.css']
    if (textExts.includes(fileExt) || fileType.startsWith('text/')) {
      textContent = buffer.toString('utf-8').slice(0, 50000) // 最多 50K 字符
    }

    return NextResponse.json({
      ok: true,
      file: {
        name: fileName,
        type: fileType,
        size: file.size,
        ext: fileExt,
        path: filePath,
      },
      textContent,
      isText: textContent.length > 0,
      isImage: fileType.startsWith('image/'),
      isPdf: fileType === 'application/pdf',
      message: textContent
        ? `已上传文件「${fileName}」（${(file.size / 1024).toFixed(1)}KB），内容已提取，可基于此文件内容对话。`
        : `已上传文件「${fileName}」（${(file.size / 1024).toFixed(1)}KB）。${fileType.startsWith('image/') ? '图片文件，视觉模型可直接分析。' : '非文本文件，仅记录文件名。'}`,
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
