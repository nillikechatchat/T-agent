import { NextRequest } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { performUpdate, type UpdateProgress } from '@/lib/updater'

export const dynamic = 'force-dynamic'

// 执行更新：SSE 流式推送进度
// 仅 admin 可执行
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 仅 admin 可执行更新
  if (session.role !== 'admin') {
    return new Response(
      JSON.stringify({ error: '仅管理员可执行系统更新' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (data: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
      }

      try {
        send({
          step: 'start',
          message: '开始更新流程…',
          progress: 0,
          done: false,
        } as UpdateProgress & { step: 'start' })

        const result = await performUpdate((p) => {
          send(p)
        })

        // 最终结果
        send({
          step: result.success ? 'done' : 'error',
          message: result.success
            ? `更新成功！新版本 ${result.newVersion}（commit ${result.newCommit}）`
            : `更新失败：${result.error}`,
          progress: result.success ? 100 : 0,
          done: true,
          success: result.success,
          newCommit: result.newCommit,
          newVersion: result.newVersion,
          error: result.error,
        })
      } catch (e) {
        send({
          step: 'error',
          message: `更新异常：${(e as Error).message}`,
          progress: 0,
          done: true,
          error: (e as Error).message,
        })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
