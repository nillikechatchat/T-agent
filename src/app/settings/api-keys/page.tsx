'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from '@/components/ui/input-otp'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Shield, Lock, Loader2, Copy, Check, AlertTriangle, Download } from 'lucide-react'

export default function ApiKeysPage() {
  const [loading, setLoading] = useState(true)
  const [otpEnabled, setOtpEnabled] = useState(false)
  const [otpSecret, setOtpSecret] = useState('')
  const [otpQrSvg, setOtpQrSvg] = useState('')
  const [otpDialogOpen, setOtpDialogOpen] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [otpSaving, setOtpSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [disableOtpOpen, setDisableOtpOpen] = useState(false)
  const [disablePassword, setDisablePassword] = useState('')
  const [passwordForm, setPasswordForm] = useState({ current: '', newPass: '', confirm: '' })
  const [passwordSaving, setPasswordSaving] = useState(false)

  useEffect(() => {
    api<{ ok: true; user: { otpEnabled: boolean } }>('/api/auth/me')
      .then((data) => {
        setOtpEnabled(Boolean(data.user?.otpEnabled))
        setLoading(false)
      })
      .catch((e) => {
        toast.error('加载安全设置失败', { description: e.message })
        setLoading(false)
      })
  }, [])

  const handleSetupOtp = async () => {
    setOtpSaving(true)
    try {
      const res = await api<{ ok: true; secret: string; qrSvg: string }>('/api/auth/otp/setup', { method: 'POST' })
      setOtpSecret(res.secret)
      setOtpQrSvg(res.qrSvg || '')
      setOtpCode('')
      setOtpDialogOpen(true)
    } catch (e) {
      toast.error('OTP 初始化失败', { description: (e as Error).message })
    } finally {
      setOtpSaving(false)
    }
  }

  const handleEnableOtp = async () => {
    setOtpSaving(true)
    try {
      const res = await api<{ ok: true; recoveryCodes: string[] }>('/api/auth/otp/enable', {
        method: 'POST',
        body: JSON.stringify({ token: otpCode, secret: otpSecret }),
      })
      setOtpEnabled(true)
      setOtpDialogOpen(false)
      setRecoveryCodes(res.recoveryCodes || [])
      toast.success('OTP 两步验证已启用')
    } catch (e) {
      toast.error('验证失败', { description: (e as Error).message })
    } finally {
      setOtpSaving(false)
    }
  }

  const handleDisableOtp = async () => {
    if (!disablePassword) {
      toast.error('请输入登录密码')
      return
    }
    setOtpSaving(true)
    try {
      await api('/api/auth/otp/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword }),
      })
      setOtpEnabled(false)
      setDisableOtpOpen(false)
      setDisablePassword('')
      toast.success('OTP 两步验证已关闭')
      // 后端会吊销所有会话，需重新登录
      setTimeout(() => { window.location.href = '/login' }, 800)
    } catch (e) {
      toast.error('验证失败', { description: (e as Error).message })
    } finally {
      setOtpSaving(false)
    }
  }

  const copySecret = () => {
    navigator.clipboard.writeText(otpSecret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const downloadRecoveryCodes = () => {
    if (recoveryCodes.length === 0) return
    const text = `T-agent 恢复码\n生成时间: ${new Date().toLocaleString('zh-CN')}\n\n${recoveryCodes
      .map((c, i) => `${i + 1}. ${c}`)
      .join('\n')}\n\n请妥善保存，每个恢复码只能使用一次。`
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'tagent-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleChangePassword = async () => {
    if (passwordForm.newPass !== passwordForm.confirm) {
      toast.error('两次输入的新密码不一致')
      return
    }
    setPasswordSaving(true)
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: passwordForm.current,
          newPassword: passwordForm.newPass,
        }),
      })
      toast.success('密码已修改')
      setPasswordForm({ current: '', newPass: '', confirm: '' })
    } catch (e) {
      toast.error('修改失败', { description: (e as Error).message })
    } finally {
      setPasswordSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" /> 修改密码
          </CardTitle>
          <CardDescription>定期更换密码以保障账户安全</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 max-w-sm">
          <div className="space-y-1.5">
            <Label htmlFor="current-pw">当前密码</Label>
            <Input
              id="current-pw"
              type="password"
              value={passwordForm.current}
              onChange={(e) => setPasswordForm((f) => ({ ...f, current: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-pw">新密码</Label>
            <Input
              id="new-pw"
              type="password"
              value={passwordForm.newPass}
              onChange={(e) => setPasswordForm((f) => ({ ...f, newPass: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-pw">确认新密码</Label>
            <Input
              id="confirm-pw"
              type="password"
              value={passwordForm.confirm}
              onChange={(e) => setPasswordForm((f) => ({ ...f, confirm: e.target.value }))}
            />
          </div>
          <Button
            onClick={handleChangePassword}
            disabled={passwordSaving || !passwordForm.current || !passwordForm.newPass}
            className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
          >
            {passwordSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
            修改密码
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5" /> 两步验证 (OTP)
          </CardTitle>
          <CardDescription>
            {otpEnabled
              ? '两步验证已启用，登录时需要输入验证码'
              : '启用两步验证为账户增加额外安全层'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {otpEnabled ? (
            <Button variant="outline" onClick={() => { setDisablePassword(''); setDisableOtpOpen(true) }} className="text-rose-600">
              关闭两步验证
            </Button>
          ) : (
            <Button onClick={handleSetupOtp} disabled={otpSaving}>
              {otpSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              启用两步验证
            </Button>
          )}
        </CardContent>
      </Card>

      {/* 恢复码仅在启用成功时展示一次 */}
      <Dialog open={recoveryCodes.length > 0} onOpenChange={(o) => { if (!o) setRecoveryCodes([]) }}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" /> 请保存恢复码
            </DialogTitle>
            <DialogDescription>
              恢复码仅展示这一次，用于验证器丢失时登录。请立即复制或下载保存。
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3">
            {recoveryCodes.map((code) => (
              <code key={code} className="text-sm font-mono text-center">{code}</code>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(recoveryCodes.join('\n'))
                toast.success('恢复码已复制')
              }}
            >
              <Copy className="h-4 w-4 mr-1" /> 复制
            </Button>
            <Button onClick={downloadRecoveryCodes}>
              <Download className="h-4 w-4 mr-1" /> 下载
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={otpDialogOpen} onOpenChange={setOtpDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>设置两步验证</DialogTitle>
            <DialogDescription>
              使用 Authenticator 应用（如 Google Authenticator、Authy）扫描或输入以下密钥
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {otpQrSvg && (
              <div
                className="mx-auto w-48 [&>svg]:h-auto [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: otpQrSvg }}
              />
            )}
            <div className="rounded-lg bg-muted p-3 text-center">
              <p className="text-xs text-muted-foreground mb-1">手动输入密钥</p>
              <div className="flex items-center justify-center gap-2">
                <code className="text-sm font-mono">{otpSecret}</code>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={copySecret}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>输入验证码</Label>
              <InputOTP maxLength={6} value={otpCode} onChange={setOtpCode}>
                <InputOTPGroup>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <InputOTPSlot key={i} index={i} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOtpDialogOpen(false)}>取消</Button>
            <Button onClick={handleEnableOtp} disabled={otpSaving || otpCode.length !== 6}>
              {otpSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              验证并启用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={disableOtpOpen} onOpenChange={setDisableOtpOpen}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" /> 关闭两步验证
            </DialogTitle>
            <DialogDescription>
              关闭后登录将不再需要验证码，且当前所有会话都会失效。请输入登录密码以确认。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="disable-otp-pw">登录密码</Label>
            <Input
              id="disable-otp-pw"
              type="password"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisableOtpOpen(false)}>取消</Button>
            <Button onClick={handleDisableOtp} disabled={otpSaving || !disablePassword} variant="destructive">
              {otpSaving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              确认关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
