'use client'

// 用户管理视图：账号 CRUD + 角色与状态管理
// 仅管理员可访问（API 层已做鉴权，前端根据 /api/auth/me 判断是否显示）
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Users,
  UserPlus,
  Trash2,
  Edit,
  Shield,
  ShieldCheck,
  Search,
  Loader2,
  KeyRound,
  CircleAlert,
  CreditCard,
} from 'lucide-react'
import { InviteCodesPanel } from '@/components/views/invite-codes-panel'
import { PromoCodesPanel } from '@/components/views/promo-codes-panel'

interface PlanOption {
  id: string
  name: string
  priceCny?: number
}

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** 列表/详情中的用户（脱敏后） */
interface UserItem {
  id: string
  username: string
  email: string
  otpEnabled: boolean
  otpEnabledAt: string | null
  lastPasswordChangeAt: string | null
  lastLoginAt: string | null
  matrixUserId: string
  matrixHomeserver: string
  role: string
  status: string
  createdAt: string
  updatedAt: string
}

/** /api/auth/me 返回的当前登录用户 */
interface CurrentUser {
  id: string
  username: string
  role: string
}

// ----------------------------------------------------
// 角色与状态的颜色映射
// ----------------------------------------------------

const ROLE_BADGE_CLASS: Record<string, string> = {
  admin: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20',
  user: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  viewer: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 border-zinc-500/20',
}

const ROLE_LABEL: Record<string, string> = {
  admin: '管理员',
  user: '用户',
  viewer: '访客',
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  disabled: 'bg-zinc-500/15 text-zinc-500 dark:text-zinc-400 border-zinc-500/20',
}

const STATUS_LABEL: Record<string, string> = {
  active: '正常',
  disabled: '已禁用',
}

// ----------------------------------------------------
// 工具函数
// ----------------------------------------------------

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    return d.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

// ----------------------------------------------------
// 主组件
// ----------------------------------------------------

export function UsersView() {
  const [users, setUsers] = useState<UserItem[]>([])
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')
  const [planOptions, setPlanOptions] = useState<PlanOption[]>([])
  const [userPlans, setUserPlans] = useState<Record<string, string>>({})
  const [planDialogUser, setPlanDialogUser] = useState<UserItem | null>(null)
  const [selectedPlan, setSelectedPlan] = useState('')
  const [savingPlan, setSavingPlan] = useState(false)
  const searchParams = useSearchParams()

  // 新建用户对话框
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState({
    username: '',
    password: '',
    email: '',
    role: 'user',
  })
  const [creating, setCreating] = useState(false)

  // 编辑用户对话框
  const [editOpen, setEditOpen] = useState(false)
  const [editing, setEditing] = useState<UserItem | null>(null)
  const [editForm, setEditForm] = useState({
    email: '',
    role: 'user',
    status: 'active',
    password: '', // 重置密码（留空表示不修改）
  })
  const [saving, setSaving] = useState(false)

  // 删除确认
  const [deleteTarget, setDeleteTarget] = useState<UserItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  // 加载当前登录用户（用于判断是否为 admin、是否为自己）
  const loadCurrentUser = useCallback(async () => {
    try {
      const data = await api<{ user: CurrentUser }>('/api/auth/me')
      setCurrentUser(data.user)
    } catch {
      // 未登录或会话过期，api() 会自动跳转登录
    }
  }, [])

  // 加载用户列表
  const loadUsers = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ users: UserItem[] }>('/api/users')
      setUsers(data.users)
    } catch (e) {
      toast.error('加载用户列表失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  const loadPlanCatalog = useCallback(async () => {
    try {
      const data = await api<{ plans: PlanOption[] }>('/api/billing')
      setPlanOptions(data.plans || [])
    } catch {
      setPlanOptions([])
    }
  }, [])

  useEffect(() => {
    loadCurrentUser()
    loadUsers()
    loadPlanCatalog()
  }, [loadCurrentUser, loadUsers, loadPlanCatalog])

  useEffect(() => {
    const focusUser = searchParams.get('userId')
    if (focusUser) setKeyword(focusUser)
  }, [searchParams])

  // 搜索过滤
  const filteredUsers = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return users
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(kw) ||
        u.email.toLowerCase().includes(kw) ||
        u.role.toLowerCase().includes(kw) ||
        u.status.toLowerCase().includes(kw)
    )
  }, [users, keyword])

  const isAdmin = currentUser?.role === 'admin'

  const loadUserPlans = useCallback(async () => {
    if (!isAdmin) return
    try {
      const data = await api<{ plans: Record<string, string> }>('/api/admin/user-plans')
      setUserPlans(data.plans || {})
    } catch {
      setUserPlans({})
    }
  }, [isAdmin])

  useEffect(() => {
    void loadUserPlans()
  }, [loadUserPlans])

  // 打开新建对话框
  const openCreate = () => {
    setCreateForm({ username: '', password: '', email: '', role: 'user' })
    setCreateOpen(true)
  }

  const openPlanDialog = (user: UserItem) => {
    setPlanDialogUser(user)
    setSelectedPlan(userPlans[user.id] || planOptions[0]?.id || '')
  }

  const submitPlan = async () => {
    if (!planDialogUser || !selectedPlan) return
    setSavingPlan(true)
    try {
      await api('/api/billing', {
        method: 'POST',
        body: JSON.stringify({ userId: planDialogUser.id, planId: selectedPlan }),
      })
      toast.success('用户套餐已更新')
      setPlanDialogUser(null)
      await loadUserPlans()
    } catch (e) {
      toast.error('调整套餐失败', { description: (e as Error).message })
    } finally {
      setSavingPlan(false)
    }
  }

  // 提交新建用户
  const submitCreate = async () => {
    if (!createForm.username.trim()) {
      toast.error('请输入用户名')
      return
    }
    if (!createForm.password) {
      toast.error('请输入密码')
      return
    }
    setCreating(true)
    try {
      const data = await api<{ user: UserItem }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          username: createForm.username.trim(),
          password: createForm.password,
          email: createForm.email.trim() || undefined,
          role: createForm.role,
        }),
      })
      setUsers((prev) => [...prev, data.user])
      toast.success('用户创建成功', { description: `${data.user.username}（${ROLE_LABEL[data.user.role] || data.user.role}）` })
      setCreateOpen(false)
    } catch (e) {
      toast.error('创建用户失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  // 打开编辑对话框
  const openEdit = (u: UserItem) => {
    setEditing(u)
    setEditForm({
      email: u.email,
      role: u.role,
      status: u.status,
      password: '',
    })
    setEditOpen(true)
  }

  // 提交编辑用户
  const submitEdit = async () => {
    if (!editing) return
    setSaving(true)
    try {
      const payload: Record<string, string> = {
        email: editForm.email.trim(),
        role: editForm.role,
        status: editForm.status,
      }
      if (editForm.password) {
        payload.password = editForm.password
      }
      const data = await api<{ user: UserItem }>(`/api/users/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      setUsers((prev) => prev.map((u) => (u.id === data.user.id ? data.user : u)))
      toast.success('用户信息已更新', { description: data.user.username })
      setEditOpen(false)
    } catch (e) {
      toast.error('更新用户失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // 确认删除用户
  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api(`/api/users/${deleteTarget.id}`, { method: 'DELETE' })
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id))
      toast.success('用户已删除', { description: deleteTarget.username })
      setDeleteTarget(null)
    } catch (e) {
      toast.error('删除用户失败', { description: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  // 非管理员提示
  if (currentUser && !isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10 text-amber-500 mb-4">
          <CircleAlert className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold">权限不足</h2>
        <p className="text-sm text-muted-foreground mt-1">仅管理员可访问用户管理页面</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {isAdmin && <InviteCodesPanel />}
      {isAdmin && <PromoCodesPanel />}

      {/* 顶部工具栏 */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索用户名、邮箱…"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <Button variant="outline" size="sm" onClick={loadUsers} disabled={loading}>
            <Loader2 className={cn('h-4 w-4', loading && 'animate-spin')} />
            刷新
          </Button>
          <Button size="sm" onClick={openCreate} className="gap-1.5 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white">
            <UserPlus className="h-4 w-4" />
            新建用户
          </Button>
        </div>
      </div>

      {/* 用户列表 */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground mb-4">
              <Users className="h-7 w-7" />
            </div>
            <h3 className="text-base font-semibold">
              {keyword ? '未找到匹配的用户' : '暂无用户'}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {keyword ? '尝试更换关键词' : '点击「新建用户」创建第一个账号'}
            </p>
            {!keyword && (
              <Button size="sm" onClick={openCreate} className="mt-4 gap-1.5">
                <UserPlus className="h-4 w-4" />
                新建用户
              </Button>
            )}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="pl-4">用户名</TableHead>
                <TableHead>邮箱</TableHead>
                <TableHead>角色</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>套餐</TableHead>
                <TableHead>最后登录</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead className="text-right pr-4">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredUsers.map((u) => {
                const isSelf = currentUser?.id === u.id
                return (
                  <TableRow key={u.id}>
                    <TableCell className="pl-4 font-medium">
                      <div className="flex items-center gap-2">
                        <span>{u.username}</span>
                        {isSelf && (
                          <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                            我
                          </Badge>
                        )}
                        {u.otpEnabled && (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.email || '—'}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn('gap-1', ROLE_BADGE_CLASS[u.role])}>
                        {u.role === 'admin' && <Shield className="h-3 w-3" />}
                        {ROLE_LABEL[u.role] || u.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(STATUS_BADGE_CLASS[u.status])}>
                        {STATUS_LABEL[u.status] || u.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                        {planOptions.find((plan) => plan.id === userPlans[u.id])?.name || userPlans[u.id] || '默认'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDate(u.lastLoginAt)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDate(u.createdAt)}
                    </TableCell>
                    <TableCell className="text-right pr-4">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEdit(u)}
                          aria-label="编辑"
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-emerald-600 hover:text-emerald-500"
                                  onClick={() => openPlanDialog(u)}
                                  disabled={planOptions.length === 0}
                                  aria-label="调整套餐"
                                  title={planOptions.length === 0 ? '未配置 BILLING_PLANS' : '调整套餐'}
                                >
                                  <CreditCard className="h-4 w-4" />
                                </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteTarget(u)}
                          disabled={isSelf}
                          aria-label="删除"
                          title={isSelf ? '不能删除自己' : '删除用户'}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* 新建用户对话框 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-emerald-500" />
              新建用户
            </DialogTitle>
            <DialogDescription>创建一个新的平台账号，密码将使用 bcrypt 哈希存储</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="create-username">用户名</Label>
              <Input
                id="create-username"
                placeholder="2-32 个字符"
                value={createForm.username}
                onChange={(e) => setCreateForm((f) => ({ ...f, username: e.target.value }))}
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-password">密码</Label>
              <Input
                id="create-password"
                type="password"
                placeholder="至少 8 位，含字母和数字"
                value={createForm.password}
                onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-email">邮箱（可选）</Label>
              <Input
                id="create-email"
                type="email"
                placeholder="user@example.com"
                value={createForm.email}
                onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label>角色</Label>
              <Select
                value={createForm.role}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, role: v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">管理员（完全权限）</SelectItem>
                  <SelectItem value="user">用户（标准权限）</SelectItem>
                  <SelectItem value="viewer">访客（只读）</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button onClick={submitCreate} disabled={creating} className="gap-1.5">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑用户对话框 */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="h-5 w-5 text-blue-500" />
              编辑用户
              {editing && (
                <span className="text-sm font-normal text-muted-foreground">— {editing.username}</span>
              )}
            </DialogTitle>
            <DialogDescription>修改邮箱、角色、状态或重置密码</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="edit-email">邮箱</Label>
              <Input
                id="edit-email"
                type="email"
                placeholder="user@example.com"
                value={editForm.email}
                onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                autoComplete="off"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>角色</Label>
                <Select
                  value={editForm.role}
                  onValueChange={(v) => setEditForm((f) => ({ ...f, role: v }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">管理员</SelectItem>
                    <SelectItem value="user">用户</SelectItem>
                    <SelectItem value="viewer">访客</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>状态</Label>
                <Select
                  value={editForm.status}
                  onValueChange={(v) => setEditForm((f) => ({ ...f, status: v }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">正常</SelectItem>
                    <SelectItem value="disabled">已禁用</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-password" className="flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5" />
                重置密码（留空则不修改）
              </Label>
              <Input
                id="edit-password"
                type="password"
                placeholder="至少 8 位，含字母和数字"
                value={editForm.password}
                onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">重置密码或禁用账号后，该用户的所有会话将被吊销</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={submitEdit} disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Edit className="h-4 w-4" />}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认对话框 */}
      <Dialog open={!!planDialogUser} onOpenChange={(open) => !open && setPlanDialogUser(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-emerald-500" />
              调整用户套餐
              {planDialogUser && (
                <span className="text-sm font-normal text-muted-foreground">— {planDialogUser.username}</span>
              )}
            </DialogTitle>
            <DialogDescription>为指定用户设置订阅套餐，变更写入审计日志并立即影响用量配额</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>目标套餐</Label>
            <Select value={selectedPlan} onValueChange={setSelectedPlan}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择套餐" />
              </SelectTrigger>
              <SelectContent>
                {planOptions.map((plan) => (
                  <SelectItem key={plan.id} value={plan.id}>
                    {plan.name}
                    {plan.priceCny && plan.priceCny > 0 ? ` · ¥${plan.priceCny}/月` : ' · 免费'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanDialogUser(null)} disabled={savingPlan}>
              取消
            </Button>
            <Button onClick={() => void submitPlan()} disabled={savingPlan || !selectedPlan} className="gap-1.5">
              {savingPlan ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
              保存套餐
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认对话框 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-destructive" />
              确认删除用户
            </AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除用户 <span className="font-semibold text-foreground">{deleteTarget?.username}</span> 吗？
              此操作不可撤销，该用户的所有会话记录将被一并清除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                confirmDelete()
              }}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90 gap-1.5"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
