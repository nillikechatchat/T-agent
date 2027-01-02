// ====================================================
// 配置生成 API（Onboarding Wizard Config Generator）
// 借鉴 SCALE OS 的 7 步配置器设计
// POST /api/wizard/config - 接收完整 WizardState，返回 GeneratedConfig
//                           支持 ?download=true 触发文件下载（返回 JSON 文件）
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { sanitizeWizardStateBody } from '@/lib/wizard-state-input'
import {
  createInitialState,
  diagnosePainPoints,
  generateAgentsMd,
  generateClaudeMd,
  generateConfig,
  generateInstallScript,
  getPainPoints,
  validateStep,
  type WizardState,
} from '@/lib/wizard-config'

export const dynamic = 'force-dynamic'

// POST /api/wizard/config — 接收 WizardState，返回 GeneratedConfig
// 查询参数 ?download=true 时，以 attachment 形式返回 JSON 文件
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const wantDownload = searchParams.get('download') === 'true'

    const parsed = await readJsonBody<Partial<WizardState>>(req)
    if (!parsed.ok) return parsed.response
    const sanitized = sanitizeWizardStateBody(parsed.body as Record<string, unknown>)
    if (!sanitized.ok) {
      return NextResponse.json({ error: sanitized.error }, { status: 400 })
    }
    const body = sanitized.value

    // 用初始状态兜底，再合并请求体
    const merged: WizardState = {
      ...createInitialState(),
      ...body,
      architecture: {
        ...createInitialState().architecture,
        ...(body.architecture ?? {}),
      },
      preferences: {
        ...createInitialState().preferences,
        ...(body.preferences ?? {}),
      },
      painPoints:
        Array.isArray(body.painPoints) && body.painPoints.length > 0
          ? body.painPoints
          : getPainPoints(),
      selectedSkills: Array.isArray(body.selectedSkills)
        ? body.selectedSkills
        : [],
    }

    // 前置校验：检查关键步骤是否合法
    const checks = [
      validateStep('system', merged),
      validateStep('agent', merged),
      validateStep('architecture', merged),
      validateStep('skills', merged),
      validateStep('preferences', merged),
    ]
    const allErrors = checks.flatMap((c) => c.errors)
    if (allErrors.length > 0) {
      return NextResponse.json(
        { error: '状态校验失败', details: allErrors },
        { status: 400 }
      )
    }

    // 生成完整配置产物
    const generatedConfig = generateConfig(merged)

    // 痛点诊断结果（信息性，不强制覆盖）
    const diagnosis = diagnosePainPoints(merged.painPoints)

    const payload = {
      generatedConfig,
      diagnosis,
      // 同时暴露各部分单独内容，便于前端按需取用
      files: {
        'AGENTS.md': generateAgentsMd(merged),
        'CLAUDE.md': generateClaudeMd(merged),
        'install.sh': generateInstallScript(merged),
      },
      state: { ...merged, generatedConfig },
      generatedAt: new Date().toISOString(),
    }

    if (wantDownload) {
      // 以附件形式返回 JSON 文件，便于客户端保存
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="t-agent-wizard-config-${Date.now()}.json"`,
        },
      })
    }

    return NextResponse.json(payload)
  } catch (e) {
    logger.error('向导配置失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '向导配置失败' }, { status: 500 })
  }
}
