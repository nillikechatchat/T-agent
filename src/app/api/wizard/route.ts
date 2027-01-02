// ====================================================
// 配置向导 API（Onboarding Wizard）
// 借鉴 SCALE OS 的 7 步配置器设计
// GET  /api/wizard       - 返回初始状态与可选项（痛点、架构预设、技能列表）
// POST /api/wizard       - 接收配置状态，生成配置文件内容并返回
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import {
  AGENT_OPTIONS,
  AVAILABLE_SKILLS,
  OS_OPTIONS,
  createInitialState,
  diagnosePainPoints,
  generateConfig,
  getArchitecturePresets,
  getPainPoints,
  type WizardState,
} from '@/lib/wizard-config'

export const dynamic = 'force-dynamic'

// GET /api/wizard — 返回向导初始状态与所有可选项
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    return NextResponse.json({
      initialState: createInitialState(),
      options: {
        os: OS_OPTIONS,
        agents: AGENT_OPTIONS,
        painPoints: getPainPoints(),
        architecturePresets: getArchitecturePresets(),
        skills: AVAILABLE_SKILLS,
      },
    })
  } catch (e) {
    logger.error('向导操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '向导操作失败' }, { status: 500 })
  }
}

// POST /api/wizard — 接收配置状态，生成配置文件内容
// 入参：WizardState（部分字段即可，缺省字段使用初始值补齐）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<Partial<WizardState>>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    // 用初始状态兜底，再合并请求体，避免字段缺失
    const merged: WizardState = {
      ...createInitialState(),
      ...body,
      // 嵌套对象需单独合并，避免被浅覆盖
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

    // 根据痛点给出推荐（仅作信息返回，不强制覆盖用户选择）
    const diagnosis = diagnosePainPoints(merged.painPoints)

    // 生成完整配置产物
    const generatedConfig = generateConfig(merged)

    return NextResponse.json({
      generatedConfig,
      diagnosis,
      state: { ...merged, generatedConfig },
    })
  } catch (e) {
    logger.error('向导操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '向导操作失败' }, { status: 500 })
  }
}
