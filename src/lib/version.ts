// ====================================================
// 平台统一版本管理
// 所有版本号引用都应从此文件导入，避免散落不一致
// ====================================================

export const PLATFORM_VERSION = 'v8.1.4'

export const PLATFORM_INFO = {
  version: PLATFORM_VERSION,
  name: 'T-agent',
  fullName: 'T-agent · 企业级智能体管理平台',
  description: '企业级 AI 智能体管理平台：物理约束层、反惰性机制、56 项技能目录、19 个 MCP 预置、配置向导、CLI 工具链、真流式输出、全量写操作强制 CSRF 防护、数据备份与恢复、按用户与智能体的数据隔离、PostgreSQL、CI/CD。',
  build: 'Next.js 16 · TypeScript 5 · Prisma',
  copyright: `© ${new Date().getFullYear()} T-agent`,
  features: [
    // 基础能力
    'ReAct 循环（Reason→Act→Observe 迭代）',
    'Rails 钩子系统（安全/完成/限流/日志）',
    'Skills 可插拔技能包（5 个内置 + 56 项技能目录）',
    'MCP 客户端（stdio/http 传输）',
    'ToolGuard 工具安全拦截',
    '子智能体 + 独立工作区',
    '任务循环控制（follow_up/steer/abort）',
    'SSE 流式输出',
    '记忆模块 + 做梦模块',
    '定时任务（cron/interval/daily/weekly）',
    'Matrix 协议集成',
    '模型价格配置 + Token 精确成本',
    '自定义 OpenAI 兼容服务商（6 个预设模板 + 远程模型拉取）',
    // v7.0.0 企业级能力
    '真流式输出（token-by-token SSE 透传）',
    '全量写操作强制 CSRF 校验（Double Submit Cookie）',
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
    '数据备份与恢复（管理员，SQLite 在线一致性快照）',
    '按用户与智能体的数据隔离（createdBy / agentId）',
    '插件市场（6 个内置插件）',
    'WASM 工具沙箱 + 工具权限系统',
    // v7.1.0 SCALE OS 方法论融合
    '物理约束层（FSM 状态机 + Hook 拦截器 + 9大检测器）',
    '反惰性机制（偷懒/暴力重试/越权/Token浪费检测）',
    '56 项技能目录（7 大分类）',
    '19 个预置 MCP 服务器目录',
    '配置向导（7步 Onboarding Wizard）',
    'CLI 运行时集成（6 个外部 CLI 运行时 + 内置运行时）',
  ],
}

// 当前版本的新功能（用于 Dashboard hero badges）
export const VERSION_HIGHLIGHTS = [
  { label: '结果驱动记忆学习', color: 'violet', isNew: true },
  { label: '反馈归因与审计', color: 'emerald', isNew: true },
  { label: '效用排序与遗忘保护', color: 'cyan', isNew: true },
  { label: 'RSI 受控闭环', color: 'blue', isNew: true },
  { label: '物理约束层', color: 'red', isNew: false },
  { label: '反惰性机制', color: 'orange', isNew: false },
  { label: '56 项技能目录', color: 'violet', isNew: false },
  { label: '19 MCP 预置', color: 'emerald', isNew: false },
  { label: '配置向导', color: 'blue', isNew: false },
  { label: 'CLI 工具链', color: 'cyan', isNew: false },
  { label: '技能上传', color: 'amber', isNew: false },
  { label: '一键优化', color: 'teal', isNew: false },
  { label: '真流式输出', color: 'violet', isNew: false },
  { label: '数据隔离', color: 'teal', isNew: false },
  { label: 'PostgreSQL', color: 'blue', isNew: false },
] as const
