// ====================================================
// 技能生态目录模块（Skills Catalog）
// 借鉴 SCALE OS 的 466+ 技能生态，为 T-agent 构建可发现、可安装的技能目录
// 本模块仅维护技能的元数据定义（目录），不涉及 DB 持久化与运行时加载
// 运行时加载与 Agent 关联请参考 src/lib/skills.ts
// ====================================================

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** 技能分类 */
export type SkillCategory =
  | 'dev-lifecycle' // 开发生命周期
  | 'quality-security' // 质量与安全
  | 'tools-platform' // 工具与平台
  | 'creative-media' // 创意与媒体
  | 'knowledge' // 知识增强
  | 'role-preset' // 角色预设
  | 'self-evolution' // 自我进化（pi-agent 专属）

/** 技能定义：目录中每一条技能的元数据 */
export interface SkillDefinition {
  id: string
  name: string
  displayName: string
  description: string
  category: SkillCategory
  /** 优先级：核心必装 / 推荐 / 可选 */
  priority: 'core' | 'recommended' | 'optional'
  /** 来源：内置 / 社区 / SCALE OS */
  source: 'builtin' | 'community' | 'scale-os'
  author?: string
  /** 社区星级（0-5） */
  stars?: number
  tags: string[]
  /** 触发条件描述 */
  trigger?: string
  /** 安装命令 */
  installCommand?: string
  /** 能力标签 */
  capabilities: string[]
  /** 是否默认启用 */
  enabled?: boolean
}

// ----------------------------------------------------
// 技能目录：50+ 技能定义
// 覆盖六大分类，参考 SCALE OS 技能生态
// ----------------------------------------------------

const SKILLS_CATALOG: SkillDefinition[] = [
  // ==================================================
  // 一、开发生命周期（dev-lifecycle）—— 16 个
  // ==================================================

  {
    id: 'skill-deep-research',
    name: 'deep-research',
    displayName: '深度研究',
    description: '指导 Agent 进行多步骤、多来源的信息检索与综合分析，产出结构化研究报告，附证据来源与置信度标注。',
    category: 'dev-lifecycle',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['研究', '检索', '分析', '多步骤', '交叉验证'],
    trigger: '当用户需要深入研究某个主题、调研技术方案或对比多个选项时',
    capabilities: ['多轮检索', '交叉验证', '结构化报告', '来源追溯'],
    enabled: true,
  },
  {
    id: 'skill-code-review',
    name: 'code-review',
    displayName: '代码审查',
    description: '从正确性、可读性、安全性、性能、可维护性五个维度系统化审查代码，按严重程度分级输出改进建议。',
    category: 'dev-lifecycle',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['代码审查', '质量', '安全', '最佳实践'],
    trigger: '当用户提交代码变更、请求 PR 审查或希望检查代码质量时',
    capabilities: ['多维审查', '问题分级', '修复建议', '最佳实践'],
    enabled: true,
  },
  {
    id: 'skill-creative-writing',
    name: 'creative-writing',
    displayName: '创意写作',
    description: '进行富有想象力与感染力的文案、故事、诗歌创作，运用隐喻、五感描写与节奏控制打动读者。',
    category: 'dev-lifecycle',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['创意', '写作', '文案', '故事'],
    trigger: '当用户需要创作文案、故事、诗歌或其他创意文本时',
    capabilities: ['多体裁适配', '情感共鸣', '结构设计', '语言打磨'],
    enabled: true,
  },
  {
    id: 'skill-task-planning',
    name: 'task-planning',
    displayName: '任务规划',
    description: '将复杂任务拆解为可执行步骤（WBS），制定执行计划、估算工时、识别风险并制定预案。',
    category: 'dev-lifecycle',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['任务规划', '拆解', '执行', '风险管理'],
    trigger: '当面对复杂任务、需要制定计划或拆解工作流时',
    capabilities: ['WBS 拆解', '关键路径', '风险预案', '里程碑管理'],
    enabled: true,
  },
  {
    id: 'skill-autopilot',
    name: 'autopilot',
    displayName: '全自主执行管线',
    description: '借鉴 SCALE OS 的 autopilot，构建从需求理解到交付的全自主执行管线，最小化人工介入。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.8,
    tags: ['自主执行', '管线', '端到端', '自动化'],
    trigger: '当用户希望 Agent 端到端自主完成一个完整任务而无需逐步指导时',
    installCommand: 'trae skill install autopilot',
    capabilities: ['自主规划', '自动执行', '自我纠错', '端到端交付'],
  },
  {
    id: 'skill-ralph',
    name: 'ralph',
    displayName: 'PRD 驱动持久循环',
    description: '以产品需求文档（PRD）为驱动，进入持久化执行循环，持续迭代直到需求全部满足。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.7,
    tags: ['PRD', '持久循环', '迭代', '需求驱动'],
    trigger: '当有完整的 PRD 文档并希望 Agent 持续迭代实现时',
    installCommand: 'trae skill install ralph',
    capabilities: ['PRD 解析', '持久循环', '需求追踪', '迭代交付'],
  },
  {
    id: 'skill-ultrawork',
    name: 'ultrawork',
    displayName: '并行执行引擎',
    description: '将大型任务拆分为多个独立子任务并行执行，最大化利用资源，显著缩短整体完成时间。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['并行', '执行引擎', '任务调度', '高性能'],
    trigger: '当任务可拆分为多个独立子任务且希望并行加速时',
    installCommand: 'trae skill install ultrawork',
    capabilities: ['任务并行', '调度优化', '结果聚合', '冲突处理'],
  },
  {
    id: 'skill-team',
    name: 'team',
    displayName: '多代理团队编排',
    description: '编排多个承担不同角色的 Agent 协作完成复杂任务，支持角色分工、任务分发与结果汇总。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.7,
    tags: ['多代理', '团队', '协作', '编排'],
    trigger: '当任务复杂到需要多个角色协作（如架构师+开发+测试）时',
    installCommand: 'trae skill install team',
    capabilities: ['角色分工', '任务分发', '协作通信', '结果汇总'],
  },
  {
    id: 'skill-ralplan',
    name: 'ralplan',
    displayName: '共识规划',
    description: '通过多轮讨论与投票达成共识，生成团队认可的执行计划，减少后续返工。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['共识', '规划', '投票', '协作'],
    trigger: '当需要多方达成一致后再执行计划时',
    installCommand: 'trae skill install ralplan',
    capabilities: ['多轮讨论', '投票机制', '冲突调和', '共识输出'],
  },
  {
    id: 'skill-deep-interview',
    name: 'deep-interview',
    displayName: '苏格拉底式需求精炼',
    description: '通过苏格拉底式提问逐步澄清模糊需求，挖掘真实意图，产出精确的需求规格。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['需求', '提问', '苏格拉底', '精炼'],
    trigger: '当用户需求模糊或表述不清，需要深入澄清时',
    installCommand: 'trae skill install deep-interview',
    capabilities: ['深度提问', '意图挖掘', '需求规格化', '边界澄清'],
  },
  {
    id: 'skill-trace',
    name: 'trace',
    displayName: '证据驱动追踪',
    description: '对每一条结论与决策进行证据追踪，建立从需求到实现的完整可追溯链路。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['追踪', '证据', '可追溯', '决策链'],
    trigger: '当需要追溯某个决策或结论的来源依据时',
    installCommand: 'trae skill install trace',
    capabilities: ['证据收集', '链路追踪', '决策溯源', '可审计'],
  },
  {
    id: 'skill-planning-with-files',
    name: 'planning-with-files',
    displayName: '持久化规划',
    description: '将规划过程与中间状态持久化到文件，支持跨会话恢复与断点续作。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['规划', '持久化', '文件', '断点续作'],
    trigger: '当任务跨越多次会话或需要保存规划进度时',
    installCommand: 'trae skill install planning-with-files',
    capabilities: ['状态持久化', '断点恢复', '进度追踪', '文件管理'],
  },
  {
    id: 'skill-spec-driven',
    name: 'spec-driven',
    displayName: '规范驱动开发',
    description: '以规范（Spec）为核心驱动开发流程，先定义接口规范再实现，保证一致性与可测试性。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['规范', '驱动', '接口', '一致性'],
    trigger: '当希望以规范先行的方式驱动开发时',
    installCommand: 'trae skill install spec-driven',
    capabilities: ['规范定义', '契约优先', '一致性校验', '文档同步'],
  },
  {
    id: 'skill-tdd-workflow',
    name: 'tdd-workflow',
    displayName: 'TDD 工作流',
    description: '遵循测试驱动开发（Red-Green-Refactor）循环，先写失败测试再实现再重构。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['TDD', '测试', 'Red-Green', '重构'],
    trigger: '当希望以测试驱动的方式开发功能时',
    installCommand: 'trae skill install tdd-workflow',
    capabilities: ['测试先行', '红绿循环', '重构安全', '覆盖率保障'],
  },
  {
    id: 'skill-refactor-guide',
    name: 'refactor-guide',
    displayName: '重构指南',
    description: '系统化识别代码异味（Code Smell）并给出重构方案，保证行为不变的前提下改善结构。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['重构', '代码异味', '改善', '结构'],
    trigger: '当代码存在异味或希望改善代码结构时',
    installCommand: 'trae skill install refactor-guide',
    capabilities: ['异味识别', '重构模式', '行为保持', '安全步骤'],
  },
  {
    id: 'skill-api-designer',
    name: 'api-designer',
    displayName: 'API 设计',
    description: '遵循 RESTful / GraphQL 最佳实践设计 API，输出 OpenAPI 规范与示例请求响应。',
    category: 'dev-lifecycle',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['API', '设计', 'RESTful', 'OpenAPI'],
    trigger: '当需要设计新 API 或评审现有 API 设计时',
    installCommand: 'trae skill install api-designer',
    capabilities: ['RESTful 设计', '规范生成', '版本管理', '示例输出'],
  },

  // ==================================================
  // 二、质量与安全（quality-security）—— 10 个
  // ==================================================

  {
    id: 'skill-ultra-qa',
    name: 'ultra-qa',
    displayName: 'QA 循环',
    description: '自动化 QA 循环：测试 → 分析 → 修复 → 验证，持续迭代直到质量达标。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.7,
    tags: ['QA', '测试', '循环', '质量'],
    trigger: '当需要持续运行质量保障循环时',
    installCommand: 'trae skill install ultra-qa',
    capabilities: ['自动测试', '缺陷分析', '修复验证', '质量门禁'],
  },
  {
    id: 'skill-ccg',
    name: 'ccg',
    displayName: '三模型交叉验证',
    description: '调用三个不同模型对同一问题给出答案并交叉验证，取共识结果以降低单模型偏差。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['交叉验证', '多模型', '共识', '降偏差'],
    trigger: '当对关键结论的准确性要求极高时',
    installCommand: 'trae skill install ccg',
    capabilities: ['多模型调用', '交叉比对', '共识决策', '偏差降低'],
  },
  {
    id: 'skill-security-audit',
    name: 'security-audit',
    displayName: '安全审计',
    description: '全面扫描代码与配置的安全漏洞，覆盖 OWASP Top 10，输出修复建议与合规报告。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.8,
    tags: ['安全', '审计', 'OWASP', '漏洞'],
    trigger: '当需要安全审计、合规检查或漏洞扫描时',
    installCommand: 'trae skill install security-audit',
    capabilities: ['漏洞扫描', 'OWASP 覆盖', '修复建议', '合规报告'],
  },
  {
    id: 'skill-performance-profile',
    name: 'performance-profile',
    displayName: '性能分析',
    description: '分析代码与系统性能瓶颈，定位热点函数与资源消耗，给出优化方案。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['性能', '分析', '瓶颈', '优化'],
    trigger: '当系统响应慢或需要性能优化时',
    installCommand: 'trae skill install performance-profile',
    capabilities: ['热点定位', '资源分析', '瓶颈识别', '优化方案'],
  },
  {
    id: 'skill-accessibility-check',
    name: 'accessibility-check',
    displayName: '无障碍检查',
    description: '依据 WCAG 标准检查界面的无障碍性，输出可访问性问题清单与修复建议。',
    category: 'quality-security',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.2,
    tags: ['无障碍', 'WCAG', 'a11y', '可访问'],
    trigger: '当需要检查界面无障碍合规性时',
    installCommand: 'trae skill install accessibility-check',
    capabilities: ['WCAG 校验', 'a11y 扫描', '问题清单', '修复建议'],
  },
  {
    id: 'skill-seo-optimize',
    name: 'seo-optimize',
    displayName: 'SEO 优化',
    description: '分析页面结构与内容，给出 SEO 优化建议，覆盖 Meta、结构化数据、性能与可读性。',
    category: 'quality-security',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.1,
    tags: ['SEO', '优化', 'Meta', '结构化数据'],
    trigger: '当希望提升页面搜索引擎排名时',
    installCommand: 'trae skill install seo-optimize',
    capabilities: ['Meta 优化', '结构化数据', '内容分析', '排名建议'],
  },
  {
    id: 'skill-lint-fixer',
    name: 'lint-fixer',
    displayName: '代码规范修复',
    description: '自动检测并修复代码规范问题，支持 ESLint / Prettier / Ruff 等主流工具的规则。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['lint', '规范', '修复', '格式化'],
    trigger: '当代码存在规范问题或需要格式化时',
    installCommand: 'trae skill install lint-fixer',
    capabilities: ['规则检测', '自动修复', '多语言支持', '配置适配'],
  },
  {
    id: 'skill-test-generator',
    name: 'test-generator',
    displayName: '测试生成',
    description: '根据现有代码自动生成单元测试与集成测试，覆盖正常路径、边界与异常场景。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['测试', '生成', '单元测试', '覆盖率'],
    trigger: '当需要为现有代码补充测试用例时',
    installCommand: 'trae skill install test-generator',
    capabilities: ['用例生成', '边界覆盖', '异常场景', '框架适配'],
  },
  {
    id: 'skill-bug-preventor',
    name: 'bug-preventor',
    displayName: 'Bug 预防',
    description: '在编码阶段识别常见 Bug 模式（空指针、越界、并发等），提前给出防御性编码建议。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['Bug', '预防', '防御性', '模式识别'],
    trigger: '当编写易错代码或希望预防常见 Bug 时',
    installCommand: 'trae skill install bug-preventor',
    capabilities: ['模式识别', '防御建议', '边界检查', '并发安全'],
  },
  {
    id: 'skill-dependency-check',
    name: 'dependency-check',
    displayName: '依赖检查',
    description: '扫描项目依赖的已知漏洞与许可证合规性，给出升级与替换建议。',
    category: 'quality-security',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['依赖', '漏洞', '许可证', '合规'],
    trigger: '当需要检查依赖安全性或合规性时',
    installCommand: 'trae skill install dependency-check',
    capabilities: ['漏洞扫描', '许可证检查', '升级建议', '替换方案'],
  },

  // ==================================================
  // 三、工具与平台（tools-platform）—— 10 个
  // ==================================================

  {
    id: 'skill-git-master',
    name: 'git-master',
    displayName: 'Git 操作专家',
    description: '精通 Git 各种操作与工作流，解决冲突、整理历史、生成规范的提交信息。',
    category: 'tools-platform',
    priority: 'core',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.8,
    tags: ['Git', '版本控制', '冲突', '提交'],
    trigger: '当涉及 Git 操作、分支管理或冲突解决时',
    installCommand: 'trae skill install git-master',
    capabilities: ['分支管理', '冲突解决', '历史整理', '规范提交'],
    enabled: true,
  },
  {
    id: 'skill-docker-helper',
    name: 'docker-helper',
    displayName: 'Docker 助手',
    description: '编写与优化 Dockerfile、docker-compose 配置，支持多阶段构建、镜像瘦身与健康检查。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['Docker', '容器', 'Dockerfile', 'Compose'],
    trigger: '当需要编写或优化容器化配置时',
    installCommand: 'trae skill install docker-helper',
    capabilities: ['Dockerfile 编写', '镜像优化', 'Compose 编排', '健康检查'],
  },
  {
    id: 'skill-ci-cd-builder',
    name: 'ci-cd-builder',
    displayName: 'CI/CD 构建',
    description: '构建 GitHub Actions / GitLab CI 等流水线配置，覆盖构建、测试、发布全流程。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['CI/CD', '流水线', 'GitHub Actions', '自动化'],
    trigger: '当需要搭建或优化持续集成/持续部署流水线时',
    installCommand: 'trae skill install ci-cd-builder',
    capabilities: ['流水线设计', '多平台支持', '发布自动化', '缓存优化'],
  },
  {
    id: 'skill-database-optimizer',
    name: 'database-optimizer',
    displayName: '数据库优化',
    description: '分析 SQL 与索引设计，优化查询性能，给出索引建议与分表分库方案。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['数据库', 'SQL', '索引', '优化'],
    trigger: '当数据库查询慢或需要优化表结构时',
    installCommand: 'trae skill install database-optimizer',
    capabilities: ['SQL 分析', '索引优化', '分表分库', '执行计划'],
  },
  {
    id: 'skill-api-tester',
    name: 'api-tester',
    displayName: 'API 测试',
    description: '根据 API 规范自动生成测试用例并执行，覆盖正常、异常与边界场景。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['API', '测试', '用例', '自动化'],
    trigger: '当需要测试 API 接口或生成接口测试时',
    installCommand: 'trae skill install api-tester',
    capabilities: ['用例生成', '自动执行', '断言校验', '报告输出'],
  },
  {
    id: 'skill-deploy-assistant',
    name: 'deploy-assistant',
    displayName: '部署助手',
    description: '协助完成应用部署，支持云原生平台、K8s、Serverless 等多种部署目标。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['部署', 'K8s', 'Serverless', '云原生'],
    trigger: '当需要部署应用到各类环境时',
    installCommand: 'trae skill install deploy-assistant',
    capabilities: ['多平台部署', '配置管理', '回滚支持', '环境隔离'],
  },
  {
    id: 'skill-monitoring-setup',
    name: 'monitoring-setup',
    displayName: '监控配置',
    description: '配置应用监控与告警，支持 Prometheus / Grafana / OpenTelemetry 等主流方案。',
    category: 'tools-platform',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.2,
    tags: ['监控', '告警', 'Prometheus', 'Grafana'],
    trigger: '当需要搭建监控体系或配置告警规则时',
    installCommand: 'trae skill install monitoring-setup',
    capabilities: ['指标采集', '告警规则', '可视化面板', '链路追踪'],
  },
  {
    id: 'skill-log-analyzer',
    name: 'log-analyzer',
    displayName: '日志分析',
    description: '分析应用日志，定位异常与错误根因，支持结构化日志与日志聚合平台。',
    category: 'tools-platform',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['日志', '分析', '异常', '根因'],
    trigger: '当需要从日志中定位问题或分析异常时',
    installCommand: 'trae skill install log-analyzer',
    capabilities: ['日志解析', '异常定位', '根因分析', '模式识别'],
  },
  {
    id: 'skill-cache-strategy',
    name: 'cache-strategy',
    displayName: '缓存策略',
    description: '设计多级缓存策略，覆盖缓存选型、失效策略、穿透/击穿/雪崩防护。',
    category: 'tools-platform',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.1,
    tags: ['缓存', 'Redis', '策略', '性能'],
    trigger: '当需要设计缓存方案或解决缓存问题时',
    installCommand: 'trae skill install cache-strategy',
    capabilities: ['缓存选型', '失效策略', '防护方案', '一致性保障'],
  },
  {
    id: 'skill-migration-helper',
    name: 'migration-helper',
    displayName: '迁移助手',
    description: '协助完成技术栈迁移、框架升级、数据库迁移等，保证迁移过程平滑可回滚。',
    category: 'tools-platform',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.0,
    tags: ['迁移', '升级', '重构', '回滚'],
    trigger: '当需要进行技术栈迁移或版本升级时',
    installCommand: 'trae skill install migration-helper',
    capabilities: ['迁移规划', '渐进式迁移', '兼容处理', '回滚保障'],
  },

  // ==================================================
  // 四、创意与媒体（creative-media）—— 5 个
  // ==================================================

  {
    id: 'skill-ui-designer',
    name: 'ui-designer',
    displayName: 'UI 设计',
    description: '设计高质量界面，遵循设计系统与可用性原则，输出组件结构与样式方案。',
    category: 'creative-media',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['UI', '设计', '界面', '设计系统'],
    trigger: '当需要设计界面或优化视觉体验时',
    installCommand: 'trae skill install ui-designer',
    capabilities: ['界面设计', '设计系统', '可用性', '响应式'],
  },
  {
    id: 'skill-ppt-master',
    name: 'ppt-master',
    displayName: 'PPT 生成',
    description: '根据主题与大纲生成结构化演示文稿，支持多种版式与视觉风格。',
    category: 'creative-media',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['PPT', '演示', '幻灯片', '汇报'],
    trigger: '当需要生成演示文稿或汇报材料时',
    installCommand: 'trae skill install ppt-master',
    capabilities: ['大纲生成', '版式设计', '视觉风格', '内容编排'],
  },
  {
    id: 'skill-doc-writer',
    name: 'doc-writer',
    displayName: '文档写作',
    description: '撰写技术文档、API 文档、用户手册，结构清晰、语言准确、便于维护。',
    category: 'creative-media',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['文档', '写作', 'API 文档', '手册'],
    trigger: '当需要撰写或完善技术文档时',
    installCommand: 'trae skill install doc-writer',
    capabilities: ['结构化写作', 'API 文档', '示例丰富', '可维护性'],
  },
  {
    id: 'skill-diagram-generator',
    name: 'diagram-generator',
    displayName: '图表生成',
    description: '根据描述生成架构图、流程图、时序图等，支持 Mermaid / PlantUML 等格式。',
    category: 'creative-media',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['图表', '架构图', '流程图', 'Mermaid'],
    trigger: '当需要生成各类图表或可视化结构时',
    installCommand: 'trae skill install diagram-generator',
    capabilities: ['架构图', '流程图', '时序图', '多格式输出'],
  },
  {
    id: 'skill-video-script',
    name: 'video-script',
    displayName: '视频脚本',
    description: '创作视频脚本，包含分镜、旁白、字幕与节奏设计，适配短视频与长视频。',
    category: 'creative-media',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.0,
    tags: ['视频', '脚本', '分镜', '旁白'],
    trigger: '当需要创作视频脚本或分镜方案时',
    installCommand: 'trae skill install video-script',
    capabilities: ['分镜设计', '旁白撰写', '节奏控制', '多体裁适配'],
  },

  // ==================================================
  // 五、知识增强（knowledge）—— 8 个
  // ==================================================

  {
    id: 'skill-learner',
    name: 'learner',
    displayName: '技能沉淀',
    description: '从每次任务中提取可复用的经验与模式，沉淀为技能知识库，持续增强能力。',
    category: 'knowledge',
    priority: 'core',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.7,
    tags: ['学习', '沉淀', '经验', '知识库'],
    trigger: '当完成任务后希望沉淀经验或更新知识库时',
    installCommand: 'trae skill install learner',
    capabilities: ['经验提取', '模式归纳', '知识沉淀', '持续增强'],
    enabled: true,
  },
  {
    id: 'skill-remember',
    name: 'remember',
    displayName: '记忆提升',
    description: '管理长期与短期记忆，跨会话保留关键信息，提升 Agent 的上下文连贯性。',
    category: 'knowledge',
    priority: 'core',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['记忆', '长期', '短期', '上下文'],
    trigger: '当需要跨会话记忆信息或提升上下文连贯性时',
    installCommand: 'trae skill install remember',
    capabilities: ['记忆管理', '信息检索', '上下文连贯', '遗忘策略'],
    enabled: true,
  },
  {
    id: 'skill-self-improve',
    name: 'self-improve',
    displayName: '自主进化',
    description: '基于反馈与表现自主优化提示词、工具使用与决策策略，实现持续自我进化。',
    category: 'knowledge',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.8,
    tags: ['进化', '自我优化', '反馈', '策略'],
    trigger: '当希望 Agent 根据反馈持续优化自身时',
    installCommand: 'trae skill install self-improve',
    capabilities: ['反馈学习', '策略优化', '提示词进化', '自我评估'],
  },
  {
    id: 'skill-knowledge-graph',
    name: 'knowledge-graph',
    displayName: '知识图谱',
    description: '构建与维护知识图谱，支持实体抽取、关系推理与图谱查询。',
    category: 'knowledge',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['知识图谱', '实体', '关系', '推理'],
    trigger: '当需要构建知识图谱或进行关系推理时',
    installCommand: 'trae skill install knowledge-graph',
    capabilities: ['实体抽取', '关系建模', '图谱查询', '推理分析'],
  },
  {
    id: 'skill-context-compressor',
    name: 'context-compressor',
    displayName: '上下文压缩',
    description: '智能压缩长上下文，保留关键信息、丢弃冗余，突破 token 限制。',
    category: 'knowledge',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['上下文', '压缩', 'token', '摘要'],
    trigger: '当上下文过长接近 token 限制时',
    installCommand: 'trae skill install context-compressor',
    capabilities: ['关键信息保留', '冗余丢弃', '语义压缩', 'token 优化'],
  },
  {
    id: 'skill-fact-checker',
    name: 'fact-checker',
    displayName: '事实核查',
    description: '对陈述进行事实核查，交叉验证多个权威来源，标注真伪与置信度。',
    category: 'knowledge',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['事实', '核查', '验证', '置信度'],
    trigger: '当需要验证某条陈述的真实性时',
    installCommand: 'trae skill install fact-checker',
    capabilities: ['多源验证', '真伪标注', '置信度评估', '来源追溯'],
  },
  {
    id: 'skill-translator',
    name: 'translator',
    displayName: '翻译专家',
    description: '高质量多语言翻译，保留语义与语气，支持技术文档、文学、商务等场景。',
    category: 'knowledge',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['翻译', '多语言', '本地化', '语义'],
    trigger: '当需要翻译文本或进行本地化时',
    installCommand: 'trae skill install translator',
    capabilities: ['多语言翻译', '语气保持', '术语统一', '场景适配'],
  },
  {
    id: 'skill-summarizer',
    name: 'summarizer',
    displayName: '摘要生成',
    description: '从长文本中提取核心要点，生成结构化摘要，支持不同长度与详细度。',
    category: 'knowledge',
    priority: 'core',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['摘要', '提炼', '要点', '结构化'],
    trigger: '当需要从长文本中提取摘要时',
    installCommand: 'trae skill install summarizer',
    capabilities: ['要点提取', '结构化摘要', '长度可控', '多文档汇总'],
    enabled: true,
  },

  // ==================================================
  // 六、角色预设（role-preset）—— 5 个
  // ==================================================

  {
    id: 'skill-architect',
    name: 'architect',
    displayName: '架构师',
    description: '以架构师视角进行系统设计，关注分层、解耦、扩展性与技术选型权衡。',
    category: 'role-preset',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.7,
    tags: ['架构师', '系统设计', '分层', '扩展性'],
    trigger: '当需要进行系统架构设计或技术选型时',
    installCommand: 'trae skill install architect',
    capabilities: ['系统设计', '技术选型', '架构权衡', '扩展性规划'],
  },
  {
    id: 'skill-devops-engineer',
    name: 'devops-engineer',
    displayName: 'DevOps 工程师',
    description: '以 DevOps 视角处理基础设施自动化、CI/CD、监控与运维，提升交付效率与稳定性。',
    category: 'role-preset',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.5,
    tags: ['DevOps', '运维', 'CI/CD', '基础设施'],
    trigger: '当需要处理运维、部署或基础设施自动化时',
    installCommand: 'trae skill install devops-engineer',
    capabilities: ['基础设施即代码', '流水线建设', '监控运维', '稳定性保障'],
  },
  {
    id: 'skill-data-scientist',
    name: 'data-scientist',
    displayName: '数据科学家',
    description: '以数据科学家视角进行数据分析、建模与可视化，从数据中提炼洞察。',
    category: 'role-preset',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.4,
    tags: ['数据科学', '分析', '建模', '可视化'],
    trigger: '当需要进行数据分析、建模或挖掘洞察时',
    installCommand: 'trae skill install data-scientist',
    capabilities: ['数据清洗', '统计建模', '可视化', '洞察提炼'],
  },
  {
    id: 'skill-product-manager',
    name: 'product-manager',
    displayName: '产品经理',
    description: '以产品经理视角进行需求分析、优先级排序与路线图规划，平衡用户价值与开发成本。',
    category: 'role-preset',
    priority: 'optional',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.3,
    tags: ['产品经理', '需求', '优先级', '路线图'],
    trigger: '当需要进行产品规划或需求分析时',
    installCommand: 'trae skill install product-manager',
    capabilities: ['需求分析', '优先级排序', '路线图规划', '价值评估'],
  },
  {
    id: 'skill-tech-lead',
    name: 'tech-lead',
    displayName: '技术负责人',
    description: '以技术负责人视角统筹技术决策、团队协作与代码质量，把控项目技术方向。',
    category: 'role-preset',
    priority: 'recommended',
    source: 'scale-os',
    author: 'SCALE OS',
    stars: 4.6,
    tags: ['技术负责人', '决策', '协作', '质量'],
    trigger: '当需要统筹技术决策或把控项目方向时',
    installCommand: 'trae skill install tech-lead',
    capabilities: ['技术决策', '团队协作', '质量把控', '风险预判'],
  },

  // ==================================================
  // 七、自我进化（self-evolution）—— pi-agent 专属核心技能
  // ==================================================

  {
    id: 'skill-darwin',
    name: 'darwin',
    displayName: '达尔文',
    description: '自然选择式自我进化技能。模拟生物进化机制，对智能体的人格、规则、策略进行变异、适应性评估与优胜劣汰，保留高适应度特性，淘汰低效行为模式。每次对话后自动评估自身表现，迭代优化人格配置文件，实现持续自我提升。',
    category: 'self-evolution',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['自我进化', '自然选择', '变异', '适应度', '人格优化', 'pi-agent'],
    trigger: '当智能体完成一轮对话后，自动评估表现并迭代优化人格/规则配置',
    installCommand: 'trae skill install darwin',
    capabilities: ['表现评估', '策略变异', '适应度打分', '优胜劣汰', '人格迭代', '配置快照'],
    enabled: true,
  },
  {
    id: 'skill-nuwa',
    name: 'nuwa',
    displayName: '女娲',
    description: '造物式自我重塑技能。借鉴女娲造人神话，赋予智能体重塑自身人格、规则与记忆结构的能力。可基于对话反馈和任务经验，重新构造更优的人格模型、规则体系和记忆组织方式，实现根本性的自我重构与能力跃迁。',
    category: 'self-evolution',
    priority: 'core',
    source: 'builtin',
    author: 'T-agent Team',
    tags: ['自我重塑', '造物', '人格重构', '规则重写', '记忆重组', 'pi-agent'],
    trigger: '当智能体发现当前人格/规则体系存在系统性缺陷，需要根本性重构时',
    installCommand: 'trae skill install nuwa',
    capabilities: ['人格重构', '规则重写', '记忆重组', '能力跃迁', '结构优化', '版本回滚'],
    enabled: true,
  },
]

// ----------------------------------------------------
// 工具函数
// ----------------------------------------------------

/**
 * 获取全部技能定义
 */
export function getAllSkills(): SkillDefinition[] {
  return SKILLS_CATALOG
}

/**
 * 按分类获取技能
 */
export function getSkillsByCategory(category: SkillCategory): SkillDefinition[] {
  return SKILLS_CATALOG.filter((s) => s.category === category)
}

/**
 * 按优先级获取技能
 */
export function getSkillsByPriority(priority: SkillDefinition['priority']): SkillDefinition[] {
  return SKILLS_CATALOG.filter((s) => s.priority === priority)
}

/**
 * 获取所有核心必装技能
 */
export function getCoreSkills(): SkillDefinition[] {
  return getSkillsByPriority('core')
}

/**
 * 按 ID 获取单个技能
 */
export function getSkillById(id: string): SkillDefinition | undefined {
  return SKILLS_CATALOG.find((s) => s.id === id)
}

/**
 * 搜索技能：匹配名称、显示名、描述、标签、能力
 * 大小写不敏感，命中任一字段即返回
 */
export function searchSkills(query: string): SkillDefinition[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return SKILLS_CATALOG.filter((s) => {
    const haystack = [
      s.name,
      s.displayName,
      s.description,
      s.trigger ?? '',
      ...s.tags,
      ...s.capabilities,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
}

// ----------------------------------------------------
// 统计常量
// ----------------------------------------------------

/** 各分类的技能数量 */
const CATEGORY_COUNTS: Record<SkillCategory, number> = {
  'dev-lifecycle': 0,
  'quality-security': 0,
  'tools-platform': 0,
  'creative-media': 0,
  knowledge: 0,
  'role-preset': 0,
  'self-evolution': 0,
}

/** 各优先级的技能数量 */
const PRIORITY_COUNTS: Record<SkillDefinition['priority'], number> = {
  core: 0,
  recommended: 0,
  optional: 0,
}

// 一次性统计
for (const skill of SKILLS_CATALOG) {
  CATEGORY_COUNTS[skill.category]++
  PRIORITY_COUNTS[skill.priority]++
}

/**
 * 技能目录统计信息
 * 包含总数、各分类数量、各优先级数量
 */
export const SKILL_STATS: {
  total: number
  byCategory: Record<SkillCategory, number>
  byPriority: Record<SkillDefinition['priority'], number>
} = {
  total: SKILLS_CATALOG.length,
  byCategory: { ...CATEGORY_COUNTS },
  byPriority: { ...PRIORITY_COUNTS },
}
