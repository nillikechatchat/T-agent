// ====================================================
// 平台统一版本管理
// 所有版本号引用都应从此文件导入，避免散落不一致
// ====================================================

export const PLATFORM_VERSION = 'v6.1.0'

export const PLATFORM_INFO = {
  version: PLATFORM_VERSION,
  name: 'T-agent',
  fullName: 'T-agent · 智能体管理平台',
  description: '一站式 AI 智能体管理平台：ReAct 循环、技能系统、MCP 客户端、工具安全、子智能体、定时任务、Matrix 集成。',
  build: 'Next.js 16 · TypeScript 5 · Prisma',
  copyright: `© ${new Date().getFullYear()} T-agent`,
  features: [
    'ReAct 循环（Reason→Act→Observe 迭代）',
    'Rails 钩子系统（安全/完成/限流/日志）',
    'Skills 可插拔技能包（4 个内置）',
    'MCP 客户端（stdio/http 传输）',
    'ToolGuard 工具安全拦截',
    '子智能体 + 独立工作区',
    '任务循环控制（follow_up/steer/abort）',
    'SSE 流式输出',
    '记忆模块 + 做梦模块',
    '定时任务（cron/interval/daily/weekly）',
    'Matrix 协议集成',
    '模型价格配置 + Token 精确成本',
    '多厂商模型集成（15+ 厂商）',
  ],
}

// 当前版本的新功能（用于 Dashboard hero badges）
export const VERSION_HIGHLIGHTS = [
  { label: 'ReAct 循环', color: 'violet', isNew: true },
  { label: 'Skills + MCP', color: 'emerald', isNew: true },
  { label: '子智能体 + 工作区', color: 'teal', isNew: true },
] as const
