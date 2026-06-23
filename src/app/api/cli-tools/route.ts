// ====================================================
// CLI 工具 API 路由
// 借鉴 SCALE OS 的 CLI 工具推荐方法论，
// 提供工具列表查询、筛选、安装脚本生成、安装状态检测能力。
//
// 路由：
// - GET /api/cli-tools — 返回所有 CLI 工具列表
// - GET /api/cli-tools?os=macos&essential=true — 按条件筛选
// - GET /api/cli-tools?os=macos&script=true — 返回安装脚本
// - GET /api/cli-tools?check=gh,jq — 检测工具安装状态
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import {
  getAllCliTools,
  getEssentialTools,
  getToolById,
  getInstallScript,
  detectOs,
  checkToolInstalled,
  checkToolsInstalled,
  CLI_TOOLS_STATS,
  type SupportedOS,
  type CliToolCategory,
} from '@/lib/cli-tools'

export const dynamic = 'force-dynamic'

// GET /api/cli-tools — 查询 CLI 工具
// 查询参数：
//   os: 'macos' | 'linux' | 'windows' — 按操作系统筛选安装命令
//   essential: 'true' | 'false' — 仅返回核心必装工具
//   category: 'search' | 'view' | 'process' | 'git' | 'cloud' | 'error' — 按分类筛选
//   script: 'true' — 返回安装脚本（需配合 os 参数）
//   tools: 'gh,jq,rg' — 指定安装脚本包含的工具（配合 script=true）
//   check: 'gh,jq' — 检测指定工具的安装状态
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const osParam = searchParams.get('os') as SupportedOS | null
  const essential = searchParams.get('essential') === 'true'
  const category = searchParams.get('category') as CliToolCategory | null
  const scriptFlag = searchParams.get('script') === 'true'
  const toolsParam = searchParams.get('tools')
  const checkParam = searchParams.get('check')

  // ---------- 分支1：检测工具安装状态 ----------
  if (checkParam) {
    const toolNames = checkParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    if (toolNames.length === 0) {
      return NextResponse.json(
        { error: 'check 参数不能为空' },
        { status: 400 }
      )
    }

    try {
      const status = await checkToolsInstalled(toolNames)
      return NextResponse.json({ check: status })
    } catch (e) {
      return NextResponse.json(
        { error: `工具检测失败：${(e as Error).message}` },
        { status: 500 }
      )
    }
  }

  // ---------- 分支2：生成安装脚本 ----------
  if (scriptFlag) {
    const os: SupportedOS = osParam || detectOs()
    if (!['macos', 'linux', 'windows'].includes(os)) {
      return NextResponse.json(
        { error: `不支持的操作系统：${os}，可选值：macos / linux / windows` },
        { status: 400 }
      )
    }

    const tools = toolsParam
      ? toolsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined

    const script = getInstallScript(os, tools)
    return NextResponse.json({
      os,
      script,
      tools: tools || getEssentialTools().map((t) => t.id),
    })
  }

  // ---------- 分支3：查询工具列表 ----------
  let tools = getAllCliTools()

  // 按核心必装筛选
  if (essential) {
    tools = tools.filter((t) => t.essential)
  }

  // 按分类筛选
  if (category) {
    const validCategories: CliToolCategory[] = [
      'search',
      'view',
      'process',
      'git',
      'cloud',
      'error',
    ]
    if (!validCategories.includes(category)) {
      return NextResponse.json(
        { error: `不支持的分类：${category}` },
        { status: 400 }
      )
    }
    tools = tools.filter((t) => t.category === category)
  }

  // 如果指定了 os，仅返回该系统的安装命令（精简响应）
  if (osParam) {
    if (!['macos', 'linux', 'windows'].includes(osParam)) {
      return NextResponse.json(
        { error: `不支持的操作系统：${osParam}` },
        { status: 400 }
      )
    }
    tools = tools.map((t) => ({
      ...t,
      installCommands: { [osParam]: t.installCommands[osParam] } as Pick<
        typeof t.installCommands,
        SupportedOS
      >,
    }))
  }

  return NextResponse.json({
    tools,
    stats: CLI_TOOLS_STATS,
    detectedOs: detectOs(),
  })
}
