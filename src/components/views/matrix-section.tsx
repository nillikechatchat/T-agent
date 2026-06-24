'use client'

// ====================================================
// Matrix 协议配置面板
// 位于 settings-view「运行时管理」之后
// 通过平台后端 /api/matrix/* 间接访问 mini-services/matrix-bridge（端口 3004）
// ====================================================

import { useState, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  MessageSquare,
  Users,
  Globe,
  Link as LinkIcon,
  Unlink,
  Plus,
  Send,
  Loader2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ChevronDown,
  UserPlus,
  Hash,
  LogIn,
  AlertTriangle,
  ServerCog,
  Terminal,
  Check,
  Play,
} from 'lucide-react'

// ====================================================
// 类型定义（与后端响应一致）
// ====================================================

interface MatrixStatus {
  ok: boolean
  savedUserId: string
  savedHomeserver: string
  hasSavedCredentials: boolean
  bridgeReachable: boolean
  bridgeOnline: boolean // bridge 服务是否在线（bridgeReachable 的语义别名）
  bridgeStatus: {
    ok: boolean
    connected: boolean
    userId: string
    homeserver: string
    deviceId: string
    message: string
  } | null
  bridgeError: string | null
  // 配置检测详情
  homeserverConfigured: boolean
  accessTokenConfigured: boolean
  autoLoginEnabled: boolean
}

interface MatrixRoom {
  roomId: string
  alias: string | null
  name: string | null
  topic: string | null
  memberCount: number
  lastMessage: string | null
  lastMessageAt: number | null
}

// ====================================================
// 常量
// ====================================================

const HOMESERVER_OPTIONS = [
  { label: 'matrix.org', value: 'https://matrix.org' },
  { label: 'tchncs.de', value: 'https://tchncs.de' },
  { label: 'envs.net', value: 'https://envs.net' },
  { label: '自定义', value: '__custom__' },
]

// ====================================================
// 主组件
// ====================================================

export function MatrixSection() {
  // --- 状态查询 ---
  const [status, setStatus] = useState<MatrixStatus | null>(null)
  const [loadingStatus, setLoadingStatus] = useState(true)
  const [testingConnection, setTestingConnection] = useState(false)
  const [autoLoggingIn, setAutoLoggingIn] = useState(false)

  // --- 登录配置 ---
  const [loginTab, setLoginTab] = useState<'password' | 'token'>('password')
  const [homeserverSelect, setHomeserverSelect] = useState<string>(
    'https://matrix.org'
  )
  const [customHomeserver, setCustomHomeserver] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  // --- 房间管理 ---
  const [rooms, setRooms] = useState<MatrixRoom[]>([])
  const [loadingRooms, setLoadingRooms] = useState(false)
  const [showCreateRoom, setShowCreateRoom] = useState(false)
  const [showJoinRoom, setShowJoinRoom] = useState(false)
  const [newRoomName, setNewRoomName] = useState('')
  const [joinRoomInput, setJoinRoomInput] = useState('')
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [joiningRoom, setJoiningRoom] = useState(false)
  const [sendingToRoomId, setSendingToRoomId] = useState<string | null>(null)
  const [testMessageText, setTestMessageText] = useState<Record<string, string>>({})

  // --- Bot 注册（高级） ---
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [showRegisterBot, setShowRegisterBot] = useState(false)
  const [botUsername, setBotUsername] = useState('')
  const [botPassword, setBotPassword] = useState('')
  const [botHomeserverSelect, setBotHomeserverSelect] = useState<string>(
    'https://matrix.org'
  )
  const [botCustomHomeserver, setBotCustomHomeserver] = useState('')
  const [botDisplayName, setBotDisplayName] = useState('')
  const [registeringBot, setRegisteringBot] = useState(false)

  // --- 启动指引 ---
  const [commandCopied, setCommandCopied] = useState(false)
  const STARTUP_COMMAND = 'docker-compose -f docker-compose.matrix.yml up -d'

  // --- 数据加载 ---
  const loadStatus = useCallback(async () => {
    setLoadingStatus(true)
    try {
      const data = await api<MatrixStatus>('/api/matrix/status')
      setStatus(data)
    } catch (e) {
      toast.error('加载 Matrix 状态失败', { description: (e as Error).message })
    } finally {
      setLoadingStatus(false)
    }
  }, [])

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true)
    try {
      const data = await api<{ ok: boolean; rooms: MatrixRoom[] }>(
        '/api/matrix/rooms'
      )
      setRooms(data.rooms || [])
    } catch (e) {
      toast.error('加载房间列表失败', { description: (e as Error).message })
    } finally {
      setLoadingRooms(false)
    }
  }, [])

  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  // --- 工具函数 ---

  /** 获取当前选择的 homeserver URL（处理自定义） */
  const getHomeserver = (selectVal: string, customVal: string) => {
    if (selectVal === '__custom__') {
      return customVal.trim()
    }
    return selectVal
  }

  /** 测试连接按钮（用平台持久化的 token，但当前 API 设计要求传 homeserver+token；这里用已登录 bridge 状态做探测） */
  const handleTestConnection = async () => {
    setTestingConnection(true)
    try {
      // 直接刷新 status，bridge 的 connected 字段就是同步状态的最直接反映
      await loadStatus()
      if (status?.bridgeReachable && status?.bridgeStatus?.connected) {
        toast.success('Matrix 桥接已连接', {
          description: status.bridgeStatus.userId,
        })
      } else if (status && !status.bridgeReachable) {
        toast.error('Bridge 服务不可达', {
          description: '请确认 mini-services/matrix-bridge 已启动（端口 3004）',
        })
      } else {
        toast.warning('Matrix 未连接', {
          description: status?.bridgeStatus?.message || '请在下方完成登录',
        })
      }
    } finally {
      setTestingConnection(false)
    }
  }

  /** 自动登录：使用平台 DB 中保存的 token 触发 bridge 登录 */
  const handleAutoLogin = async () => {
    setAutoLoggingIn(true)
    try {
      const result = await api<{
        ok: boolean
        userId: string
        homeserver: string
        message?: string
      }>('/api/matrix/auto-login', { method: 'POST' })
      toast.success('Matrix 自动登录成功', {
        description: result.userId,
      })
      // 刷新状态 + 房间列表
      await loadStatus()
      loadRooms()
    } catch (e) {
      toast.error('自动登录失败', { description: (e as Error).message })
    } finally {
      setAutoLoggingIn(false)
    }
  }

  /** 登录 Matrix */
  const handleLogin = async () => {
    const homeserver = getHomeserver(homeserverSelect, customHomeserver)
    if (!homeserver) {
      toast.error('请选择或输入 homeserver')
      return
    }
    if (loginTab === 'password') {
      if (!username.trim()) {
        toast.error('请输入用户名')
        return
      }
      if (!password) {
        toast.error('请输入密码')
        return
      }
    } else {
      if (!accessToken.trim()) {
        toast.error('请输入 accessToken')
        return
      }
    }

    setLoggingIn(true)
    try {
      const payload =
        loginTab === 'password'
          ? { homeserver, username: username.trim(), password }
          : { homeserver, accessToken: accessToken.trim() }

      const result = await api<{ ok: boolean; userId: string; homeserver: string }>(
        '/api/matrix/login',
        { method: 'POST', body: JSON.stringify(payload) }
      )

      toast.success('Matrix 登录成功', {
        description: result.userId,
      })

      // 清空敏感字段
      setPassword('')
      setAccessToken('')

      // 刷新状态 + 房间列表
      await loadStatus()
      loadRooms()
    } catch (e) {
      toast.error('登录失败', { description: (e as Error).message })
    } finally {
      setLoggingIn(false)
    }
  }

  /** 创建房间 */
  const handleCreateRoom = async () => {
    if (!newRoomName.trim()) {
      toast.error('请输入房间名称')
      return
    }
    setCreatingRoom(true)
    try {
      const result = await api<{ ok: boolean; roomId: string }>(
        '/api/matrix/create-room',
        { method: 'POST', body: JSON.stringify({ name: newRoomName.trim() }) }
      )
      toast.success('房间创建成功', { description: result.roomId })
      setShowCreateRoom(false)
      setNewRoomName('')
      loadRooms()
    } catch (e) {
      toast.error('创建房间失败', { description: (e as Error).message })
    } finally {
      setCreatingRoom(false)
    }
  }

  /** 加入房间 */
  const handleJoinRoom = async () => {
    if (!joinRoomInput.trim()) {
      toast.error('请输入房间 ID 或别名')
      return
    }
    setJoiningRoom(true)
    try {
      const result = await api<{ ok: boolean; roomId: string }>(
        '/api/matrix/join-room',
        {
          method: 'POST',
          body: JSON.stringify({ roomIdOrAlias: joinRoomInput.trim() }),
        }
      )
      toast.success('已加入房间', { description: result.roomId })
      setShowJoinRoom(false)
      setJoinRoomInput('')
      loadRooms()
    } catch (e) {
      toast.error('加入房间失败', { description: (e as Error).message })
    } finally {
      setJoiningRoom(false)
    }
  }

  /** 给指定房间发送测试消息 */
  const handleSendTestMessage = async (room: MatrixRoom) => {
    const text = testMessageText[room.roomId]?.trim() || 'Hello from T-agent 平台 🤖'
    setSendingToRoomId(room.roomId)
    try {
      await api<{ ok: boolean; eventId: string }>('/api/matrix/send', {
        method: 'POST',
        body: JSON.stringify({ roomId: room.roomId, text }),
      })
      toast.success('消息已发送', {
        description: `→ ${room.name || room.alias || room.roomId}`,
      })
      setTestMessageText((prev) => ({ ...prev, [room.roomId]: '' }))
    } catch (e) {
      toast.error('发送失败', { description: (e as Error).message })
    } finally {
      setSendingToRoomId(null)
    }
  }

  /** 注册新 Bot 用户 */
  const handleRegisterBot = async () => {
    if (!botUsername.trim()) {
      toast.error('请输入 Bot 用户名')
      return
    }
    if (!botPassword || botPassword.length < 8) {
      toast.error('Bot 密码至少 8 位')
      return
    }
    const homeserver = getHomeserver(botHomeserverSelect, botCustomHomeserver)
    if (!homeserver) {
      toast.error('请选择或输入 homeserver')
      return
    }

    setRegisteringBot(true)
    try {
      const result = await api<{
        ok: boolean
        userId: string
        accessToken: string
      }>('/api/matrix/register', {
        method: 'POST',
        body: JSON.stringify({
          username: botUsername.trim(),
          password: botPassword,
          homeserver,
          displayName: botDisplayName.trim() || undefined,
        }),
      })
      toast.success('Bot 注册成功', {
        description: `${result.userId}（请妥善保存 accessToken，仅显示一次）`,
      })
      // 在控制台打印 accessToken，方便用户取用（公共 homeserver 注册受限）
      console.log('[Matrix] 新 Bot 注册成功，access_token 已保存（不在控制台显示）')
      setShowRegisterBot(false)
      setBotUsername('')
      setBotPassword('')
      setBotDisplayName('')
    } catch (e) {
      toast.error('Bot 注册失败', {
        description: (e as Error).message,
      })
      toast.info('提示：公共 homeserver 通常需要 captcha，建议改用 token 登录',
        { duration: 6000 })
    } finally {
      setRegisteringBot(false)
    }
  }

  /** 复制 bridge 启动命令到剪贴板 */
  const handleCopyStartupCommand = async () => {
    try {
      await navigator.clipboard.writeText(STARTUP_COMMAND)
      setCommandCopied(true)
      setTimeout(() => setCommandCopied(false), 2000)
      toast.success('启动命令已复制', {
        description: '请在项目根目录的终端中执行',
      })
    } catch {
      toast.error('复制失败，请手动选择命令复制')
    }
  }

  // --- 状态徽章计算 ---
  const statusBadge = (() => {
    if (loadingStatus) {
      return (
        <Badge className="bg-muted text-muted-foreground hover:bg-muted gap-1">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          检测中
        </Badge>
      )
    }
    if (!status) {
      return (
        <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 gap-1">
          <AlertTriangle className="h-2.5 w-2.5" />
          未知
        </Badge>
      )
    }
    if (!status.bridgeReachable) {
      return (
        <Badge className="bg-red-500/15 text-red-600 dark:text-red-400 hover:bg-red-500/15 gap-1">
          <XCircle className="h-2.5 w-2.5" />
          Bridge 不可达
        </Badge>
      )
    }
    if (status.bridgeStatus?.connected) {
      return (
        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 gap-1">
          <CheckCircle2 className="h-2.5 w-2.5" />
          已连接
        </Badge>
      )
    }
    if (status.hasSavedCredentials) {
      return (
        <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 gap-1">
          <AlertTriangle className="h-2.5 w-2.5" />
          未连接（已配置）
        </Badge>
      )
    }
    return (
      <Badge className="bg-muted text-muted-foreground hover:bg-muted gap-1">
        <Unlink className="h-2.5 w-2.5" />
        未配置
      </Badge>
    )
  })()

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <MessageSquare className="h-3.5 w-3.5" />
              </div>
              Matrix 协议
              {statusBadge}
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              配置 Matrix 联邦通信，支持外部客户端（Element 等）参与对话
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadStatus()
              loadRooms()
            }}
            disabled={loadingStatus || loadingRooms}
            className="h-7 gap-1.5 text-xs"
          >
            {loadingStatus || loadingRooms ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            刷新
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* ============ Bridge 离线启动指引（仅 bridge 不可达时显示） ============ */}
        {!loadingStatus && status && !status.bridgeOnline && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/[0.06] p-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  Matrix Bridge 服务未启动
                </div>
                <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                  Bridge 是独立的 Docker 服务（端口 3004），需在项目根目录手动启动后才能使用 Matrix 功能。
                </p>
              </div>
            </div>
            {/* 启动命令 + 一键启动按钮（复制命令到剪贴板，因 bridge 是独立 Docker 服务无法从 Web 直接启动） */}
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center gap-1.5 rounded-md bg-amber-950/10 dark:bg-amber-950/30 border border-amber-500/20 px-2.5 py-1.5 font-mono text-[11px] text-amber-800 dark:text-amber-200 overflow-x-auto">
                <Terminal className="h-3 w-3 shrink-0 opacity-70" />
                <span className="whitespace-nowrap">{STARTUP_COMMAND}</span>
              </div>
              <Button
                size="sm"
                onClick={handleCopyStartupCommand}
                className="h-8 shrink-0 gap-1 text-[11px] bg-gradient-to-br from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white"
                title="复制启动命令到剪贴板（Bridge 是独立 Docker 服务，需在终端手动执行）"
              >
                {commandCopied ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
                {commandCopied ? '已复制' : '一键启动'}
              </Button>
            </div>
            {/* 配置检测 + 操作按钮 */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <div className="flex items-center gap-1.5 text-[10px] text-amber-700/70 dark:text-amber-300/70">
                <span>配置检测：</span>
                <span className={cn('inline-flex items-center gap-0.5', status.homeserverConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500')}>
                  {status.homeserverConfigured ? <Check className="h-2.5 w-2.5" /> : <XCircle className="h-2.5 w-2.5" />}
                  Homeserver
                </span>
                <span className={cn('inline-flex items-center gap-0.5', status.accessTokenConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500')}>
                  {status.accessTokenConfigured ? <Check className="h-2.5 w-2.5" /> : <XCircle className="h-2.5 w-2.5" />}
                  Token
                </span>
                {status.autoLoginEnabled && (
                  <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                    <Check className="h-2.5 w-2.5" />
                    自动登录
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => loadStatus()}
                disabled={loadingStatus}
                className="h-7 ml-auto gap-1 text-[11px]"
              >
                {loadingStatus ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                重新检测
              </Button>
            </div>
          </div>
        )}

        {/* ============ Section 1: 连接状态 ============ */}
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ServerCog className="h-3.5 w-3.5" />
            连接状态
          </div>
          {loadingStatus ? (
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 w-64" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-muted-foreground">Matrix User ID:</span>
                <code className="font-mono text-emerald-600 dark:text-emerald-400 break-all">
                  {status?.bridgeStatus?.userId ||
                    status?.savedUserId ||
                    '—（未配置）'}
                </code>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-muted-foreground">Homeserver:</span>
                <code className="font-mono text-foreground/80 break-all">
                  {status?.bridgeStatus?.homeserver ||
                    status?.savedHomeserver ||
                    '—'}
                </code>
              </div>
              {status?.bridgeStatus?.message && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="text-muted-foreground">状态消息:</span>
                  <span className="text-foreground/70">
                    {status.bridgeStatus.message}
                  </span>
                </div>
              )}
              {status?.bridgeError && (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                  <AlertTriangle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                  <span className="break-all">{status.bridgeError}</span>
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={testingConnection || loadingStatus}
                  className="h-7 gap-1.5 text-xs"
                >
                  {testingConnection ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  测试连接
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleAutoLogin}
                  disabled={
                    autoLoggingIn ||
                    loadingStatus ||
                    !status?.hasSavedCredentials
                  }
                  className="h-7 gap-1.5 text-xs"
                  title={
                    status?.hasSavedCredentials
                      ? '使用已保存的 token 自动登录 Bridge'
                      : '请先手动登录一次以保存凭据'
                  }
                >
                  {autoLoggingIn ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <LogIn className="h-3 w-3" />
                  )}
                  自动登录
                </Button>
              </div>
            </>
          )}
        </div>

        <Separator />

        {/* ============ Section 2: 登录配置 ============ */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <LogIn className="h-3.5 w-3.5" />
            登录配置
          </div>
          <Tabs value={loginTab} onValueChange={(v) => setLoginTab(v as 'password' | 'token')}>
            <TabsList className="h-8">
              <TabsTrigger value="password" className="text-xs gap-1">
                <Globe className="h-3 w-3" />
                密码登录
              </TabsTrigger>
              <TabsTrigger value="token" className="text-xs gap-1">
                <LinkIcon className="h-3 w-3" />
                Token 登录
              </TabsTrigger>
            </TabsList>

            {/* 密码登录 */}
            <TabsContent value="password" className="space-y-3 pt-2">
              <HomeserverPicker
                value={homeserverSelect}
                customValue={customHomeserver}
                onChange={setHomeserverSelect}
                onCustomChange={setCustomHomeserver}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">用户名</Label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="如 t-agent-bot"
                    className="h-8 text-sm"
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">密码</Label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-8 text-sm"
                    autoComplete="current-password"
                  />
                </div>
              </div>
            </TabsContent>

            {/* Token 登录 */}
            <TabsContent value="token" className="space-y-3 pt-2">
              <HomeserverPicker
                value={homeserverSelect}
                customValue={customHomeserver}
                onChange={setHomeserverSelect}
                onCustomChange={setCustomHomeserver}
              />
              <div className="space-y-1.5">
                <Label className="text-xs">Access Token</Label>
                <Textarea
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="从 Element → 设置 → 帮助 & 关于 → 访问令牌 复制"
                  rows={3}
                  className="text-sm font-mono resize-none"
                />
                <p className="text-[10px] text-muted-foreground">
                  Token 等同于账号密码，请妥善保管；登录成功后会自动保存到平台数据库
                </p>
              </div>
            </TabsContent>
          </Tabs>

          <Button
            onClick={handleLogin}
            disabled={loggingIn}
            className="h-8 gap-1.5 text-xs w-full sm:w-auto"
          >
            {loggingIn ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogIn className="h-3.5 w-3.5" />
            )}
            登录
          </Button>
        </div>

        <Separator />

        {/* ============ Section 3: 房间管理 ============ */}
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              房间管理
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowCreateRoom(true)}
                className="h-7 gap-1.5 text-xs"
              >
                <Plus className="h-3 w-3" />
                创建房间
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowJoinRoom(true)}
                className="h-7 gap-1.5 text-xs"
              >
                <Hash className="h-3 w-3" />
                加入房间
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={loadRooms}
                disabled={loadingRooms}
                className="h-7 gap-1.5 text-xs"
              >
                {loadingRooms ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                刷新
              </Button>
            </div>
          </div>

          {/* 房间列表 */}
          {loadingRooms ? (
            <div className="space-y-2">
              {[1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : rooms.length === 0 ? (
            <div className="text-center py-6 text-xs text-muted-foreground border border-dashed rounded-lg">
              <Users className="h-6 w-6 mx-auto mb-1.5 opacity-30" />
              暂未加入任何房间
              <div className="mt-1">
                点击「创建房间」或「加入房间」开始
              </div>
            </div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {rooms.map((room) => (
                <div
                  key={room.roomId}
                  className="rounded-lg border bg-card/50 p-2.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium truncate">
                          {room.name || room.alias || room.roomId}
                        </span>
                        <Badge variant="outline" className="text-[9px] gap-0.5">
                          <Users className="h-2.5 w-2.5" />
                          {room.memberCount}
                        </Badge>
                      </div>
                      <code className="text-[10px] font-mono text-muted-foreground break-all">
                        {room.roomId}
                      </code>
                      {room.topic && (
                        <p className="text-[10px] text-muted-foreground mt-0.5 line-clamp-1">
                          {room.topic}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={testMessageText[room.roomId] || ''}
                      onChange={(e) =>
                        setTestMessageText((prev) => ({
                          ...prev,
                          [room.roomId]: e.target.value,
                        }))
                      }
                      placeholder="测试消息内容（留空发送默认问候）"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSendTestMessage(room)}
                      disabled={sendingToRoomId === room.roomId}
                      className="h-7 gap-1 text-xs"
                    >
                      {sendingToRoomId === room.roomId ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Send className="h-3 w-3" />
                      )}
                      发送
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <Separator />

        {/* ============ Section 4: Bot 注册（高级，可折叠） ============ */}
        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-left hover:bg-muted/50 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <UserPlus className="h-3.5 w-3.5" />
                Bot 注册（高级）
              </div>
              <ChevronDown
                className={cn(
                  'h-3.5 w-3.5 text-muted-foreground transition-transform',
                  advancedOpen && 'rotate-180'
                )}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3 space-y-2">
            <p className="text-[11px] text-muted-foreground">
              为每个 Agent 创建独立的 Bot 用户（建议手动在 homeserver 注册后用 Token 登录，
              公共 homeserver 的注册 API 多半会被 captcha 拦截）
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowRegisterBot(true)}
              className="h-7 gap-1.5 text-xs"
            >
              <UserPlus className="h-3 w-3" />
              注册新 Bot
            </Button>
          </CollapsibleContent>
        </Collapsible>

        {/* ============ 底部说明 ============ */}
        <div className="text-[10px] text-muted-foreground bg-muted/40 rounded p-2 flex items-start gap-2">
          <MessageSquare className="h-3 w-3 mt-0.5 flex-shrink-0" />
          <div>
            <strong>架构说明：</strong>
            前端不直接访问 Matrix Bridge（端口 3004）；所有请求通过平台后端 /api/matrix/* 转发。
            Bridge 服务须先启动：<code className="font-mono bg-muted px-1 rounded">docker-compose -f docker-compose.matrix.yml up -d</code>
            （或使用脚本 <code className="font-mono bg-muted px-1 rounded">scripts/start-matrix.sh</code>）
          </div>
        </div>
      </CardContent>

      {/* ============ 创建房间 Dialog ============ */}
      <Dialog open={showCreateRoom} onOpenChange={setShowCreateRoom}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              创建 Matrix 房间
            </DialogTitle>
            <DialogDescription>
              默认创建私密房间，可选填邀请的 Matrix 用户 MXID
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">房间名称</Label>
              <Input
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="如 T-agent 协作室"
                className="text-sm"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateRoom()
                }}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="outline" size="sm" className="h-8">
                取消
              </Button>
            </DialogClose>
            <Button
              onClick={handleCreateRoom}
              disabled={creatingRoom || !newRoomName.trim()}
              size="sm"
              className="h-8 gap-1.5"
            >
              {creatingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ 加入房间 Dialog ============ */}
      <Dialog open={showJoinRoom} onOpenChange={setShowJoinRoom}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Hash className="h-4 w-4" />
              加入 Matrix 房间
            </DialogTitle>
            <DialogDescription>
              输入房间 ID（如 !abc:matrix.org）或别名（如 #t-agent:matrix.org）
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">房间 ID 或别名</Label>
              <Input
                value={joinRoomInput}
                onChange={(e) => setJoinRoomInput(e.target.value)}
                placeholder="!abcdef:matrix.org 或 #room:matrix.org"
                className="text-sm font-mono"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoinRoom()
                }}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="outline" size="sm" className="h-8">
                取消
              </Button>
            </DialogClose>
            <Button
              onClick={handleJoinRoom}
              disabled={joiningRoom || !joinRoomInput.trim()}
              size="sm"
              className="h-8 gap-1.5"
            >
              {joiningRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Hash className="h-3.5 w-3.5" />
              )}
              加入
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ 注册 Bot Dialog ============ */}
      <Dialog open={showRegisterBot} onOpenChange={setShowRegisterBot}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-4 w-4" />
              注册新 Bot 用户
            </DialogTitle>
            <DialogDescription>
              公共 homeserver 注册受限，建议在 Element 中手动注册后改用 Token 登录
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <HomeserverPicker
              value={botHomeserverSelect}
              customValue={botCustomHomeserver}
              onChange={setBotHomeserverSelect}
              onCustomChange={setBotCustomHomeserver}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">用户名</Label>
                <Input
                  value={botUsername}
                  onChange={(e) => setBotUsername(e.target.value)}
                  placeholder="如 t-agent-bot"
                  className="text-sm"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">显示名（可选）</Label>
                <Input
                  value={botDisplayName}
                  onChange={(e) => setBotDisplayName(e.target.value)}
                  placeholder="如 T-agent Bot"
                  className="text-sm"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">密码（≥8 位）</Label>
              <Input
                type="password"
                value={botPassword}
                onChange={(e) => setBotPassword(e.target.value)}
                placeholder="••••••••"
                className="text-sm"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="outline" size="sm" className="h-8">
                取消
              </Button>
            </DialogClose>
            <Button
              onClick={handleRegisterBot}
              disabled={registeringBot || !botUsername.trim() || !botPassword}
              size="sm"
              className="h-8 gap-1.5"
            >
              {registeringBot ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" />
              )}
              注册
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ====================================================
// 子组件：Homeserver 选择器（Select + 自定义 Input）
// ====================================================

interface HomeserverPickerProps {
  value: string
  customValue: string
  onChange: (v: string) => void
  onCustomChange: (v: string) => void
}

function HomeserverPicker({
  value,
  customValue,
  onChange,
  onCustomChange,
}: HomeserverPickerProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="space-y-1.5">
        <Label className="text-xs">Homeserver</Label>
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue placeholder="选择 homeserver" />
          </SelectTrigger>
          <SelectContent>
            {HOMESERVER_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value} className="text-xs">
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {value === '__custom__' && (
        <div className="space-y-1.5">
          <Label className="text-xs">自定义 homeserver URL</Label>
          <Input
            value={customValue}
            onChange={(e) => onCustomChange(e.target.value)}
            placeholder="https://your-homeserver.com"
            className="h-8 text-sm font-mono"
          />
        </div>
      )}
    </div>
  )
}
