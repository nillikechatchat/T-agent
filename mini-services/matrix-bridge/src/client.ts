// ====================================================
// Matrix 客户端管理（单例）
// 基于 matrix-bot-sdk，维护一个全局 MatrixClient 实例
// ====================================================

import {
  MatrixClient,
  AutojoinRoomsMixin,
  SimpleFsStorageProvider,
  LogService,
} from 'matrix-bot-sdk'
import { notifyIncoming } from './platform-api'

/** Bridge 本地存储文件（保存同步 token 等） */
const STORAGE_PATH = process.env.MATRIX_STORAGE_PATH || './data/matrix-bridge.db'

/** 全局 MatrixClient 单例 */
let client: MatrixClient | null = null

/** 当前连接的 homeserver URL */
let currentHomeserver: string = ''

/** 当前登录的 Matrix userId */
let currentUserId: string = ''

/** 当前登录的 accessToken（内存中保留，用于返回给平台持久化） */
let currentAccessToken: string = ''

/** 当前 deviceId */
let currentDeviceId: string = ''

/** 是否已启动消息监听 */
let listening = false

/** 连接状态消息（用于 /status 展示） */
let statusMessage: string = '未连接'

// ====================================================
// 内部工具
// ====================================================

/** 确保 storage 目录存在（SimpleFsStorageProvider 不会自动建目录） */
function ensureStorageReady(): SimpleFsStorageProvider {
  try {
    // SimpleFsStorageProvider 构造时会尝试打开文件，目录不存在会抛错
    return new SimpleFsStorageProvider(STORAGE_PATH)
  } catch (e) {
    console.warn(
      '[matrix/client] SimpleFsStorageProvider 初始化失败，回退到内存存储:',
      (e as Error).message
    )
    // 回退：使用空 storage（matrix-bot-sdk 会用内存）
    return new SimpleFsStorageProvider(STORAGE_PATH)
  }
}

/** 应用 AutojoinRoomsMixin（自动接受邀请加入房间） */
function applyAutojoin(c: MatrixClient): void {
  try {
    AutojoinRoomsMixin.setupOnClient(c)
  } catch (e) {
    console.warn('[matrix/client] AutojoinRoomsMixin 设置失败:', (e as Error).message)
  }
}

// ====================================================
// 公开 API
// ====================================================

/**
 * 密码登录 Matrix。
 * 使用 matrix-bot-sdk 的 loginWithPassword，登录成功后保存 client 单例。
 *
 * @returns { userId, accessToken, deviceId, homeserver }
 */
export async function loginWithPassword(
  homeserver: string,
  username: string,
  password: string,
  deviceId?: string
): Promise<{
  userId: string
  accessToken: string
  deviceId: string
  homeserver: string
}> {
  // 先创建一个临时 client 用于登录（不带 token）
  const tempStorage = ensureStorageReady()
  const tempClient = new MatrixClient(homeserver, '', tempStorage)

  let loginRes: {
    user_id?: string
    access_token?: string
    device_id?: string
    home_server?: string
  }
  try {
    loginRes = await tempClient.loginWithPassword(username, password, deviceId)
  } catch (e) {
    statusMessage = `密码登录失败: ${(e as Error).message}`
    throw e
  }

  const token = loginRes.access_token || ''
  const userId = loginRes.user_id || ''
  const did = loginRes.device_id || ''
  if (!token || !userId) {
    throw new Error('登录响应缺少 access_token 或 user_id')
  }

  // 用获取到的 token 创建正式 client
  await setClient(homeserver, token, userId, did)
  statusMessage = '已连接（密码登录）'
  return {
    userId,
    accessToken: token,
    deviceId: did,
    homeserver,
  }
}

/**
 * Token 登录（自动登录用这个）。
 * 直接用 accessToken 创建 MatrixClient 单例。
 */
export async function loginWithToken(
  homeserver: string,
  accessToken: string
): Promise<{
  userId: string
  accessToken: string
  deviceId: string
  homeserver: string
}> {
  const storage = ensureStorageReady()
  const c = new MatrixClient(homeserver, accessToken, storage)
  applyAutojoin(c)

  // 验证 token 有效性：获取 userId
  let userId: string
  try {
    userId = await c.getUserId()
  } catch (e) {
    statusMessage = `Token 登录失败（token 无效）: ${(e as Error).message}`
    throw e
  }

  client = c
  currentHomeserver = homeserver
  currentUserId = userId
  currentAccessToken = accessToken
  currentDeviceId = '' // token 登录无法获取 deviceId，留空
  statusMessage = '已连接（Token 登录）'

  console.log(
    `[matrix/client] Token 登录成功: ${userId} @ ${homeserver}`
  )
  return {
    userId,
    accessToken,
    deviceId: '',
    homeserver,
  }
}

/**
 * 内部：设置 client 单例（密码登录成功后调用）。
 */
async function setClient(
  homeserver: string,
  accessToken: string,
  userId: string,
  deviceId: string
): Promise<void> {
  const storage = ensureStorageReady()
  const c = new MatrixClient(homeserver, accessToken, storage)
  applyAutojoin(c)

  client = c
  currentHomeserver = homeserver
  currentUserId = userId
  currentAccessToken = accessToken
  currentDeviceId = deviceId
}

/** 获取当前 client（未连接返回 null） */
export function getClient(): MatrixClient | null {
  return client
}

/** 是否已连接 */
export function isConnected(): boolean {
  return client !== null && currentUserId !== ''
}

/** 获取连接状态摘要（供 /status 端点使用） */
export function getStatus(): {
  connected: boolean
  userId: string
  homeserver: string
  deviceId: string
  message: string
} {
  return {
    connected: isConnected(),
    userId: currentUserId,
    homeserver: currentHomeserver,
    deviceId: currentDeviceId,
    message: statusMessage,
  }
}

/**
 * 启动消息监听。
 * 监听 `room.message` 事件，过滤自己发的消息，POST 到平台 /api/matrix/incoming。
 * 幂等：重复调用不会重复注册。
 */
export async function startListening(): Promise<void> {
  if (!client) {
    console.warn('[matrix/client] startListening: client 未连接')
    return
  }
  if (listening) {
    return
  }
  listening = true

  const myUserId = currentUserId

  client.on('room.message', async (roomId: string, event: any) => {
    try {
      // 过滤非消息事件
      if (event.type !== 'm.room.message' && event.content?.msgtype !== 'm.text') {
        // 允许 m.text / m.notice / m.emote 等 msgtype，但事件 type 必须是 m.room.message
        if (event.type !== 'm.room.message') return
      }

      // 过滤自己发的消息
      if (event.sender === myUserId) return

      const content = event.content || {}
      const body: string = content.body || ''
      if (!body) return

      // 提取房间别名（best-effort，失败不阻塞）
      let roomAlias: string | null = null
      try {
        const state = await client!.getRoomStateEvent(
          roomId,
          'm.room.canonical_alias',
          ''
        )
        roomAlias = state?.alias || null
      } catch {
        // 无 canonical alias，忽略
      }

      // 通知平台
      await notifyIncoming({
        bridgeEventId: `bridge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        eventId: event.event_id,
        roomId,
        roomAlias,
        sender: event.sender,
        senderDisplayName: content.displayname || null,
        senderAvatarUrl: content.avatar_url || null,
        body,
        msgtype: content.msgtype || 'm.text',
        originServerTs: event.origin_server_ts,
        fromExternal: true,
      })
    } catch (e) {
      console.error('[matrix/client] 消息回调处理失败:', (e as Error).message)
    }
  })

  // 启动同步
  try {
    await client.start()
    statusMessage = '已连接（监听中）'
    console.log('[matrix/client] 消息监听已启动')
  } catch (e) {
    statusMessage = `监听启动失败: ${(e as Error).message}`
    console.error('[matrix/client] start() 失败:', (e as Error).message)
    listening = false
    throw e
  }
}

/**
 * 登出：停止同步，清理单例。
 */
export async function logout(): Promise<void> {
  if (client) {
    try {
      await client.stop()
    } catch (e) {
      console.warn('[matrix/client] stop() 失败:', (e as Error).message)
    }
  }
  client = null
  currentHomeserver = ''
  currentUserId = ''
  currentAccessToken = ''
  currentDeviceId = ''
  listening = false
  statusMessage = '未连接'
}

export { currentAccessToken }
