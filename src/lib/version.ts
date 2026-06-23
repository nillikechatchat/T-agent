// ====================================================
// 平台统一版本管理
// 所有版本号引用都应从此文件导入，避免散落不一致
// ====================================================

export const PLATFORM_VERSION = 'v7.0.0'

export const PLATFORM_INFO = {
  version: PLATFORM_VERSION,
  name: 'T-agent',
  fullName: 'T-agent · 企业级智能体管理平台',
  description: '企业级 AI 智能体管理平台：真流式输出、CSRF 防护、速率限制、结构化日志、LRU 缓存、多租户、PostgreSQL、CI/CD、OpenAPI 文档、插件市场、WASM 沙箱。',
  build: 'Next.js 16 · TypeScript 5 · Prisma',
  copyright: `© ${new Date().getFullYear()} T-agent`,
  features: [
    // 基础能力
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
    // v7.0.0 企业级能力
    '真流式输出（token-by-token SSE 透传）',
    'CSRF 防护（Double Submit Cookie）',
    '速率限制（login/otp/api/write/mcp 策略）',
    'React Error Boundary + 加载骨架',
    '结构化日志 + 请求追踪（AsyncLocalStorage）',
    '健康检查 + 指标采集（/api/health、/api/metrics）',
    'LRU 缓存层（TTL + 命中率统计 + 装饰器）',
    'cron 字段跳跃算法 + 分页 API',
    'hermes.ts 模块化拆分（workflow-engine + memory-context）',
    'PostgreSQL 双模式支持',
    'GitHub Actions CI/CD（test/build/security）',
    'OpenAPI 3.0 文档 + Swagger UI',
    '多租户基础设施（行级隔离）',
    '插件市场（6 个内置插件）',
    'WASM 工具沙箱 + 工具权限系统',
  ],
}

// 当前版本的新功能（用于 Dashboard hero badges）
export const VERSION_HIGHLIGHTS = [
  { label: '真流式输出', color: 'violet', isNew: true },
  { label: 'CSRF + 速率限制', color: 'rose', isNew: true },
  { label: '结构化日志', color: 'emerald', isNew: true },
  { label: 'LRU 缓存层', color: 'amber', isNew: true },
  { label: 'PostgreSQL', color: 'blue', isNew: true },
  { label: '多租户', color: 'teal', isNew: true },
  { label: 'CI/CD', color: 'cyan', isNew: true },
  { label: '插件市场', color: 'fuchsia', isNew: true },
  { label: 'WASM 沙箱', color: 'orange', isNew: true },
] as const
