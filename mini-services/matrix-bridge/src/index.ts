// ====================================================
// Matrix Bridge 服务入口
// Express 服务，端口 3004
// 对接平台后端 src/app/api/matrix/* 的转发目标
// ====================================================

import express, { Request, Response, NextFunction } from 'express'
import cors from 'cors'
import {
  loginWithPassword,
  loginWithToken,
  getClient,
  isConnected,
  getStatus,
  startListening,
  logout,
} from './client'

const PORT = parseInt(process.env.MATRIX_BRIDGE_PORT || '3004', 10)

function isSafeHomeserver(value: unknown): boolean {
  if (typeof value !== 'string' || !value || value.length > 1000) return false
  try {
    const parsed = new URL(value)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (hostname === 'metadata.google.internal' || hostname === '100.100.100.200') return false
    const ipv4 = hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
    if (ipv4) {
      const octets = [1, 2, 3, 4].map((index) => Number(ipv4[index]))
      if (octets[0] === 169 && octets[1] === 254) return false
      if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return false
    }
    return true
  } catch {
    return false
  }
}

const app = express()

// 中间件
app.use(cors())
app.use(express.json({ limit: '2mb' }))

// 简单请求日志
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`[bridge] ${req.method} ${req.url}`)
  next()
})

// ====================================================
// 1. GET /health — 健康检查
// ====================================================
app.get('/health', (_req: Request, res: Response) => {
  res.json({ ok: true })
})

// ====================================================
// 2. POST /api/matrix/login — 登录 Matrix
// 请求体：{ homeserver, username, password } 或 { homeserver, accessToken }
// 返回：{ ok, userId, accessToken, deviceId, homeserver }
// ====================================================
app.post(
  '/api/matrix/login',
  async (req: Request, res: Response) => {
    const { homeserver, username, password, accessToken, deviceId } = req.body || {}

    if (!homeserver || typeof homeserver !== 'string') {
      return res.status(400).json({ error: 'homeserver 不能为空' })
    }
    if (!isSafeHomeserver(homeserver)) {
      return res.status(400).json({ error: 'homeserver 必须是合法的 HTTP(S) 地址' })
    }

    try {
      // 先登出已有连接
      if (isConnected()) {
        await logout()
      }

      let result: {
        userId: string
        accessToken: string
        deviceId: string
        homeserver: string
      }

      if (accessToken) {
        // Token 登录
        result = await loginWithToken(homeserver, accessToken)
      } else if (username && password) {
        // 密码登录
        result = await loginWithPassword(homeserver, username, password, deviceId)
      } else {
        return res.status(400).json({
          error: '需要提供 accessToken 或 username+password',
        })
      }

      // 登录成功后启动消息监听
      try {
        await startListening()
      } catch (e) {
        // 监听启动失败不影响登录成功，仅警告
        console.warn('[bridge] 登录后启动监听失败:', (e as Error).message)
      }

      return res.json({
        ok: true,
        userId: result.userId,
        accessToken: result.accessToken,
        deviceId: result.deviceId,
        homeserver: result.homeserver,
      })
    } catch (e) {
      const err = e as Error & { errcode?: string; status?: number }
      console.error('[bridge] /login 失败:', err.message)
      return res.status(err.status || 401).json({
        error: err.message || '登录失败',
        errcode: err.errcode,
      })
    }
  }
)

// ====================================================
// 3. POST /api/matrix/register — 注册新用户
// 请求体：{ username, password, homeserver?, displayName? }
// 返回：{ ok, userId, accessToken, deviceId }
// ====================================================
app.post(
  '/api/matrix/register',
  async (req: Request, res: Response) => {
    const { username, password, homeserver, displayName } = req.body || {}

    if (!username || typeof username !== 'string') {
      return res.status(400).json({ error: 'username 不能为空' })
    }
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ error: 'password 不能为空' })
    }

    // homeserver 优先用请求体，否则用当前已连接的 homeserver
    const hs =
      homeserver ||
      getStatus().homeserver ||
      process.env.MATRIX_HOMESERVER ||
      ''
    if (!hs) {
      return res.status(400).json({
        error: 'homeserver 不能为空（请在请求体中提供或先登录）',
      })
    }
    if (!isSafeHomeserver(hs)) {
      return res.status(400).json({ error: 'homeserver 必须是合法的 HTTP(S) 地址' })
    }

    try {
      // 用 matrix-bot-sdk 的 register（需要创建临时 client）
      const { MatrixClient } = await import('matrix-bot-sdk')
      const tempClient = new MatrixClient(hs, '')

      const registerRes = await tempClient.register(username, password)
      const userId: string = registerRes.user_id || ''
      const token: string = registerRes.access_token || ''
      const did: string = registerRes.device_id || ''

      if (!userId || !token) {
        return res.status(500).json({
          error: '注册响应缺少 user_id 或 access_token',
        })
      }

      // 可选：设置显示名
      if (displayName && token) {
        try {
          const profileClient = new MatrixClient(hs, token)
          await profileClient.setDisplayName(displayName)
        } catch (e) {
          console.warn('[bridge] 设置显示名失败:', (e as Error).message)
        }
      }

      return res.status(201).json({
        ok: true,
        userId,
        accessToken: token,
        deviceId: did,
      })
    } catch (e) {
      const err = e as Error & { errcode?: string; status?: number; body?: any }
      console.error('[bridge] /register 失败:', err.message)
      const errMsg =
        err.body?.error || err.message || '注册失败'
      return res.status(err.status || 400).json({
        error: errMsg,
        errcode: err.body?.errcode || err.errcode,
      })
    }
  }
)

// ====================================================
// 4. GET /api/matrix/status — 连接状态
// 返回：{ ok, connected, userId, homeserver, deviceId, message }
// ====================================================
app.get('/api/matrix/status', (_req: Request, res: Response) => {
  const s = getStatus()
  return res.json({
    ok: true,
    connected: s.connected,
    userId: s.userId,
    homeserver: s.homeserver,
    deviceId: s.deviceId,
    message: s.message,
  })
})

// ====================================================
// 5. GET /api/matrix/rooms — 已加入的房间列表
// 返回：{ ok, rooms: [{ roomId, alias, name, topic, memberCount, lastMessage, lastMessageAt }] }
// ====================================================
app.get('/api/matrix/rooms', async (_req: Request, res: Response) => {
  const client = getClient()
  if (!client) {
    return res.status(400).json({
      error: 'Matrix 未连接，请先登录',
    })
  }

  try {
    const joinedRoomIds: string[] = await client.getJoinedRooms()

    const rooms = await Promise.all(
      joinedRoomIds.map(async (roomId: string) => {
        let alias: string | null = null
        let name: string | null = null
        let topic: string | null = null
        let memberCount = 0
        let lastMessage: string | null = null
        let lastMessageAt: number | null = null

        // best-effort 获取房间元数据，单个失败不影响整体
        try {
          const canonicalAlias = await client.getRoomStateEvent(
            roomId,
            'm.room.canonical_alias',
            ''
          )
          alias = canonicalAlias?.alias || null
        } catch {
          // ignore
        }

        try {
          const nameEvent = await client.getRoomStateEvent(
            roomId,
            'm.room.name',
            ''
          )
          name = nameEvent?.name || null
        } catch {
          // ignore
        }

        try {
          const topicEvent = await client.getRoomStateEvent(
            roomId,
            'm.room.topic',
            ''
          )
          topic = topicEvent?.topic || null
        } catch {
          // ignore
        }

        try {
          const members = await client.getJoinedRoomMembers(roomId)
          memberCount = Array.isArray(members) ? members.length : 0
        } catch {
          // ignore
        }

        // best-effort 获取最近一条消息（通过 messages API）
        try {
          const messages = await client.getEventContext(roomId, {
            limit: 10,
          })
          const events = messages?.events_before || []
          // 找最后一条 m.room.message
          for (const ev of events) {
            if (ev.type === 'm.room.message' && ev.content?.body) {
              lastMessage = ev.content.body
              lastMessageAt = ev.origin_server_ts || null
              break
            }
          }
        } catch {
          // ignore
        }

        return {
          roomId,
          alias,
          name,
          topic,
          memberCount,
          lastMessage,
          lastMessageAt,
        }
      })
    )

    return res.json({ ok: true, rooms })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    console.error('[bridge] /rooms 失败:', err.message)
    return res.status(err.status || 500).json({
      error: err.message || '获取房间列表失败',
      errcode: err.errcode,
    })
  }
})

// ====================================================
// 6. POST /api/matrix/send — 发送文本消息
// 请求体：{ roomId, text }
// 返回：{ ok, eventId }
// ====================================================
app.post('/api/matrix/send', async (req: Request, res: Response) => {
  const client = getClient()
  if (!client) {
    return res.status(400).json({
      error: 'Matrix 未连接，请先登录',
    })
  }

  const { roomId, text } = req.body || {}
  if (!roomId || typeof roomId !== 'string') {
    return res.status(400).json({ error: 'roomId 不能为空' })
  }
  if (typeof text !== 'string' || text.length === 0) {
    return res.status(400).json({ error: 'text 不能为空' })
  }

  try {
    const eventId = await client.sendMessage(roomId, {
      msgtype: 'm.text',
      body: text,
    })
    return res.json({ ok: true, eventId })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number }
    console.error('[bridge] /send 失败:', err.message)
    return res.status(err.status || 500).json({
      error: err.message || '发送失败',
      errcode: err.errcode,
    })
  }
})

// ====================================================
// 7. POST /api/matrix/create-room — 创建房间
// 请求体：{ name, invitees?, alias?, isPrivate?, topic? }
// 返回：{ ok, roomId }
// ====================================================
app.post('/api/matrix/create-room', async (req: Request, res: Response) => {
  const client = getClient()
  if (!client) {
    return res.status(400).json({
      error: 'Matrix 未连接，请先登录',
    })
  }

  const { name, invitees, alias, isPrivate, topic } = req.body || {}
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'name 不能为空' })
  }

  try {
    const createOptions: any = {
      name,
      // 私密房间：invite_only + preset private；公开房间：preset public_chat
      preset: isPrivate ? 'private_chat' : 'public_chat',
      invite: Array.isArray(invitees) ? invitees : undefined,
      room_alias_name: alias || undefined,
      topic: topic || undefined,
    }
    // 私密房间设置 invite_only
    if (isPrivate) {
      createOptions.initial_state = [
        {
          type: 'm.room.join_rules',
          state_key: '',
          content: { join_rule: 'invite' },
        },
      ]
    }

    const { room_id: roomId } = await client.createRoom(createOptions)
    return res.status(201).json({ ok: true, roomId })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number; body?: any }
    console.error('[bridge] /create-room 失败:', err.message)
    const errMsg =
      err.body?.error || err.message || '创建房间失败'
    return res.status(err.status || 500).json({
      error: errMsg,
      errcode: err.body?.errcode || err.errcode,
    })
  }
})

// ====================================================
// 8. POST /api/matrix/join-room — 加入房间
// 请求体：{ roomIdOrAlias, viaServers? }
// 返回：{ ok, roomId }
// ====================================================
app.post('/api/matrix/join-room', async (req: Request, res: Response) => {
  const client = getClient()
  if (!client) {
    return res.status(400).json({
      error: 'Matrix 未连接，请先登录',
    })
  }

  const { roomIdOrAlias, viaServers } = req.body || {}
  if (!roomIdOrAlias || typeof roomIdOrAlias !== 'string') {
    return res.status(400).json({ error: 'roomIdOrAlias 不能为空' })
  }

  try {
    const roomId = await client.joinRoom(
      roomIdOrAlias,
      Array.isArray(viaServers) ? viaServers : undefined
    )
    return res.json({ ok: true, roomId })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number; body?: any }
    console.error('[bridge] /join-room 失败:', err.message)
    const errMsg =
      err.body?.error || err.message || '加入房间失败'
    return res.status(err.status || 500).json({
      error: errMsg,
      errcode: err.body?.errcode || err.errcode,
    })
  }
})

// ====================================================
// 9. POST /api/matrix/invite — 邀请用户
// 请求体：{ roomId, userId }
// 返回：{ ok: true }
// ====================================================
app.post('/api/matrix/invite', async (req: Request, res: Response) => {
  const client = getClient()
  if (!client) {
    return res.status(400).json({
      error: 'Matrix 未连接，请先登录',
    })
  }

  const { roomId, userId } = req.body || {}
  if (!roomId || typeof roomId !== 'string') {
    return res.status(400).json({ error: 'roomId 不能为空' })
  }
  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'userId 不能为空' })
  }

  try {
    await client.inviteUser(roomId, userId)
    return res.json({ ok: true })
  } catch (e) {
    const err = e as Error & { errcode?: string; status?: number; body?: any }
    console.error('[bridge] /invite 失败:', err.message)
    const errMsg =
      err.body?.error || err.message || '邀请失败'
    return res.status(err.status || 500).json({
      error: errMsg,
      errcode: err.body?.errcode || err.errcode,
    })
  }
})

// ====================================================
// 10. POST /api/matrix/auto-login — 触发自动登录（前端可调）
// 使用环境变量 MATRIX_HOMESERVER + MATRIX_ACCESS_TOKEN
// 返回：{ ok, connected, userId, homeserver }
// ====================================================
app.post('/api/matrix/auto-login', async (_req: Request, res: Response) => {
  const hs = process.env.MATRIX_HOMESERVER || ''
  const token = process.env.MATRIX_ACCESS_TOKEN || ''

  if (!hs || !token) {
    return res.status(400).json({
      ok: false,
      error: '未配置 MATRIX_HOMESERVER / MATRIX_ACCESS_TOKEN 环境变量',
    })
  }

  try {
    if (isConnected()) {
      const s = getStatus()
      return res.json({
        ok: true,
        connected: true,
        userId: s.userId,
        homeserver: s.homeserver,
        message: '已连接（无需重复登录）',
      })
    }

    const result = await loginWithToken(hs, token)
    try {
      await startListening()
    } catch (e) {
      console.warn('[bridge] auto-login 后启动监听失败:', (e as Error).message)
    }

    return res.json({
      ok: true,
      connected: true,
      userId: result.userId,
      homeserver: result.homeserver,
      message: '自动登录成功',
    })
  } catch (e) {
    const err = e as Error
    console.error('[bridge] /auto-login 失败:', err.message)
    return res.status(401).json({
      ok: false,
      error: err.message || '自动登录失败',
    })
  }
})

// ====================================================
// 11. POST /api/matrix/logout — 登出
// ====================================================
app.post('/api/matrix/logout', async (_req: Request, res: Response) => {
  try {
    await logout()
    return res.json({ ok: true })
  } catch (e) {
    return res.status(500).json({
      ok: false,
      error: (e as Error).message,
    })
  }
})

// ====================================================
// 全局错误处理
// ====================================================
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[bridge] 未捕获错误:', err.message)
  res.status(500).json({ error: err.message || '内部错误' })
})

// ====================================================
// 启动服务 + 自动登录
// ====================================================

async function tryAutoLoginOnStartup(): Promise<void> {
  const hs = process.env.MATRIX_HOMESERVER || ''
  const token = process.env.MATRIX_ACCESS_TOKEN || ''
  if (!hs || !token) {
    console.log(
      '[bridge] 未配置 MATRIX_HOMESERVER / MATRIX_ACCESS_TOKEN，跳过启动自动登录'
    )
    return
  }
  try {
    console.log(`[bridge] 启动自动登录: ${hs}`)
    await loginWithToken(hs, token)
    await startListening()
    console.log('[bridge] 启动自动登录成功')
  } catch (e) {
    console.error('[bridge] 启动自动登录失败:', (e as Error).message)
  }
}

app.listen(PORT, () => {
  console.log(`[bridge] Matrix Bridge 服务已启动，端口 ${PORT}`)
  // 异步自动登录，不阻塞服务启动
  tryAutoLoginOnStartup().catch((e) => {
    console.error('[bridge] 启动自动登录异常:', (e as Error).message)
  })
})

export default app
