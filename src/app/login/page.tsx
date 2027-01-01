'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Sparkles, Lock, User, ShieldCheck, Loader2, KeyRound, UserPlus } from 'lucide-react'
import { useTheme } from 'next-themes'
import { PLATFORM_VERSION } from '@/lib/version'
import { OtpCode } from '@/components/mova/otp-code'
import { cn } from '@/lib/utils'

export default function LoginPage() {
  const { resolvedTheme } = useTheme()
  const [step, setStep] = useState<'login' | 'otp' | 'recover' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [otpToken, setOtpToken] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [userId, setUserId] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [registrationEnabled, setRegistrationEnabled] = useState(false)
  const [registrationInviteRequired, setRegistrationInviteRequired] = useState(true)
  const [registerEmail, setRegisterEmail] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteStatus, setInviteStatus] = useState<string | null>(null)

  const nextTarget = (): string => {
    if (typeof window === 'undefined') return '/'
    const params = new URLSearchParams(window.location.search)
    const candidates = [params.get('next'), params.get('from')]
    for (const raw of candidates) {
      if (!raw || !raw.startsWith('/') || raw.startsWith('//')) continue
      if (raw.startsWith('/welcome') || raw.startsWith('/pricing') || raw.startsWith('/login')) continue
      return raw
    }
    return '/'
  }

  useEffect(() => {
    let active = true
    const params = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams()
    const wantsRegister =
      typeof window !== 'undefined' &&
      params.get('mode') === 'register'
    const sharedInvite = (params.get('invite') || '').trim().toUpperCase()
    if (/^[A-Z0-9]{4,16}$/.test(sharedInvite)) {
      setInviteCode(sharedInvite)
      setStep('register')
    }
    fetch('/api/auth/register', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => res.json())
      .then((data: { enabled?: boolean; requiresInvite?: boolean }) => {
        if (!active) return
        setRegistrationEnabled(Boolean(data.enabled))
        setRegistrationInviteRequired(data.requiresInvite !== false)
        if (data.enabled && (wantsRegister || sharedInvite)) setStep('register')
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (step !== 'register' || !registrationInviteRequired || inviteCode.length < 4) {
      setInviteStatus(null)
      return
    }
    if (inviteCode.length < 8) {
      setInviteStatus(null)
      return
    }
    let active = true
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/auth/invite?code=${encodeURIComponent(inviteCode)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      })
      .then(async (res) => {
        const data = await res.json() as { valid?: boolean; reason?: string }
        if (!active) return
        if (res.status === 429) {
          setInviteStatus('校验过于频繁，请稍候再试')
          return
        }
        setInviteStatus(data.valid === true ? 'valid' : data.reason || '邀请码不可用')
      })
      .catch(() => {})
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [step, registrationInviteRequired, inviteCode])

  const handleRegister = async () => {
    if (registrationInviteRequired && inviteStatus !== 'valid') {
      setError(inviteStatus || '请输入有效邀请码')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          email: registerEmail,
          inviteCode,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '注册失败')
        return
      }
      window.location.href = nextTarget()
    } catch {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  const handleLogin = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '登录失败')
        return
      }
      if (data.requireOTP) {
        setUserId(data.userId)
        setChallengeToken(data.challengeToken || '')
        setStep('otp')
      } else {
        // 登录成功，使用 window.location 确保完整刷新（携带新 cookie）
        window.location.href = nextTarget()
      }
    } catch (e) {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  const handleOTP = async (code = otpToken): Promise<boolean> => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, otpToken: code, challengeToken }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '验证失败')
        // 挑战令牌失效：必须回到密码环节重新登录
        if (data.code === 'CHALLENGE_INVALID' || data.code === 'CHALLENGE_EXHAUSTED') {
          setStep('login')
          setOtpToken('')
          setChallengeToken('')
        }
        return false
      }
      // OTP 验证成功，使用 window.location 确保完整刷新（携带新 cookie）
      window.location.href = nextTarget()
      return true
    } catch (e) {
      setError('网络错误')
      return false
    } finally {
      setLoading(false)
    }
  }

  const handleRecover = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/otp/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, recoveryCode, challengeToken }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '恢复码无效')
        if (data.code === 'CHALLENGE_INVALID' || data.code === 'CHALLENGE_EXHAUSTED') {
          setStep('login')
          setRecoveryCode('')
          setChallengeToken('')
        }
        return
      }
      // 恢复码验证成功，使用 window.location 确保完整刷新（携带新 cookie）
      window.location.href = nextTarget()
    } catch (e) {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-emerald-500/5 via-teal-500/5 to-violet-500/5 p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20 mb-3">
            <Sparkles className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">T-agent</h1>
          <p className="text-sm text-muted-foreground mt-1">智能体管理平台 · {PLATFORM_VERSION}</p>
        </div>

        <Card className="shadow-xl">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              {step === 'login' && <><Lock className="h-4 w-4" /> 登录</>}
              {step === 'otp' && <><ShieldCheck className="h-4 w-4" /> 二次验证</>}
              {step === 'recover' && <><KeyRound className="h-4 w-4" /> 恢复码登录</>}
              {step === 'register' && <><UserPlus className="h-4 w-4" /> 注册账号</>}
            </CardTitle>
            <CardDescription className="text-xs">
              {step === 'login' && '请输入用户名和密码'}
              {step === 'otp' && '请输入验证器 App 中的 6 位验证码'}
              {step === 'recover' && '请输入开通二次验证时保存的恢复码'}
              {step === 'register' && '创建新账号（需管理员开启自助注册）'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 'login' && (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1"><User className="h-3 w-3" /> 用户名</Label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                    placeholder="admin"
                    className="h-10"
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1"><Lock className="h-3 w-3" /> 密码</Label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                    placeholder="••••••••"
                    className="h-10"
                  />
                </div>
              </>
            )}

            {step === 'register' && (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1"><User className="h-3 w-3" /> 用户名</Label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="至少 2 个字符"
                    className="h-10"
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1"><Lock className="h-3 w-3" /> 密码</Label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 8 位，包含字母和数字"
                    className="h-10"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1">邮箱（可选）</Label>
                  <Input
                    type="email"
                    value={registerEmail}
                    onChange={(e) => setRegisterEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-10"
                  />
                </div>
                {registrationInviteRequired && (
                  <div className="space-y-1.5">
                    <Label className="text-xs flex items-center gap-1"><KeyRound className="h-3 w-3" /> 邀请码</Label>
                    <Input
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))}
                      placeholder="XXXXXXXX"
                      className="h-10 font-mono tracking-widest"
                      maxLength={16}
                    />
                    {inviteStatus && (
                      <p className={cn(
                        'text-[10px]',
                        inviteStatus === 'valid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      )}>
                        {inviteStatus === 'valid' ? '邀请码有效，可以完成注册' : inviteStatus}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}

            {step === 'otp' && (
              <div className="space-y-2">
                <OtpCode
                  length={6}
                  onValueChange={(value) => {
                    setOtpToken(value)
                    if (error) setError('')
                  }}
                  onComplete={handleOTP}
                  theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
                  prompt="请输入验证器 App 中的 6 位验证码"
                  helperText="输入完成后自动验证"
                  verifyingLabel="正在验证…"
                  errorLabel={error || '验证码不正确，请重试'}
                  resetLabel="重新输入"
                  verifiedLabel="验证成功"
                />
                <button
                  onClick={() => { setStep('recover'); setOtpToken(''); setError('') }}
                  className="mx-auto block text-[10px] text-muted-foreground hover:text-foreground underline"
                >
                  无法接收验证码？使用恢复码登录
                </button>
              </div>
            )}

            {step === 'recover' && (
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1"><KeyRound className="h-3 w-3" /> 恢复码</Label>
                <Input
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.toUpperCase().slice(0, 8))}
                  onKeyDown={(e) => e.key === 'Enter' && handleRecover()}
                  placeholder="XXXXXXXX"
                  className="h-12 text-center text-lg tracking-[0.3em] font-mono"
                  maxLength={8}
                  autoFocus
                />
                <p className="text-[10px] text-muted-foreground">输入开通二次验证时保存的 8 位恢复码（不区分大小写）</p>
              </div>
            )}

            {error && step !== 'otp' && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}

            <Button
              onClick={step === 'login' ? handleLogin : step === 'register' ? handleRegister : step === 'otp' ? () => { void handleOTP() } : handleRecover}
              disabled={loading || (step === 'login' ? (!username || !password) : step === 'register' ? (!username || !password || (registrationInviteRequired && inviteStatus !== 'valid')) : step === 'otp' ? otpToken.length !== 6 : recoveryCode.length < 4)}
              className="w-full h-10 bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : step === 'login' ? '登录' : step === 'register' ? '注册并登录' : step === 'otp' ? '验证' : '恢复登录'}
            </Button>

            {step === 'login' && (
              <p className="text-center text-[10px] text-muted-foreground">
                登录即表示同意遵守平台使用规范；账号问题请联系管理员
              </p>
            )}
            {step === 'login' && registrationEnabled && (
              <button
                onClick={() => { setStep('register'); setError('') }}
                className="w-full text-center text-[11px] text-emerald-600 hover:underline dark:text-emerald-400"
              >
                {registrationInviteRequired ? '没有账号？使用邀请码注册' : '没有账号？立即注册'}
              </button>
            )}
            {(step === 'otp' || step === 'recover') && (
              <button
                onClick={() => { setStep('login'); setOtpToken(''); setRecoveryCode(''); setChallengeToken(''); setError('') }}
                className="w-full text-center text-[10px] text-muted-foreground hover:text-foreground"
              >
                ← 返回登录
              </button>
            )}
            {step === 'register' && (
              <button
                onClick={() => { setStep('login'); setError('') }}
                className="w-full text-center text-[10px] text-muted-foreground hover:text-foreground"
              >
                ← 返回登录
              </button>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-[10px] text-muted-foreground mt-4">
          T-agent © 2025 · 多运行时智能体管理平台
        </p>
        <p className="mt-1.5 flex items-center justify-center gap-3 text-center text-[11px]">
          <a href="/welcome" className="text-muted-foreground hover:text-foreground hover:underline">
            产品首页
          </a>
          <a href="/pricing" className="text-emerald-600 hover:underline dark:text-emerald-400">
            查看套餐与定价
          </a>
        </p>
      </div>
    </div>
  )
}
