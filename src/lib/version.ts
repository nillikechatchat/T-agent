// ====================================================
// 平台统一版本管理
// 所有版本号引用都应从此文件导入，避免散落不一致
// ====================================================

export const PLATFORM_VERSION = 'v3.2.0'

export const PLATFORM_INFO = {
  version: PLATFORM_VERSION,
  name: 'AgentForge',
  fullName: 'AgentForge · 智能体管理平台',
  description: '一站式 AI 智能体管理平台：创建、编排、对话、分析，并实时追踪 AI 前沿动态与论文。',
  build: 'Next.js 16 · TypeScript 5 · Prisma',
  copyright: `© ${new Date().getFullYear()} AgentForge`,
  features: [
    '多运行时支持（内置/Hermes/OpenClaw）',
    '记忆模块 + 做梦模块',
    '工作流链式编排',
    'Markdown + a2ui 富 UI 渲染',
    'SSE 实时通知',
    '多厂商模型集成',
  ],
}

// 当前版本的新功能（用于 Dashboard hero badges）
export const VERSION_HIGHLIGHTS = [
  { label: '多运行时', color: 'violet', isNew: true },
  { label: '记忆 + 做梦模块', color: 'emerald', isNew: true },
  { label: '工作流 @ 关联对话', color: 'teal', isNew: true },
] as const
