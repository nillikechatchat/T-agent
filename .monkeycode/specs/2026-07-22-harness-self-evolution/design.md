# Harness 自进化引擎

Feature Name: harness-self-evolution
Updated: 2026-07-22

## 描述

本设计将 T-agent 的自我进化从"单维度人格评分"升级为"多维度 Harness 自进化平台"。基于 2025-2026 年前沿研究的核心洞察：

- **Harness-layer Evolution**（翁荔 / SEAGym）：自进化发生在 Prompt、Memory、Skill、Tool 和控制逻辑组成的 Harness 层，而非模型权重
- **EvoSkill**：从执行轨迹中自动提炼可复用 Skill，正负样本分离，验证门禁
- **MetaSkill-Evolve**：双时间尺度框架，任务技能快速进化，元技能慢速自优化
- **SelfMem**：记忆自优化，Agent 拥有记忆动作空间（检查、编写、修订、审查）
- **SEA**：自修改限制在小的转向适配器中，通过 anytime-valid 门禁控制
- **SARSI**：维护机器可读的自我模型指导递归改进
- **RSEA**：通过 held-out 验证集防止进化中的遗忘

首个版本聚焦 Skill 和 Memory 两个维度，Prompt 微调为轻量信号，Tool 和控制逻辑预留接口。

## 架构

```mermaid
flowchart TB
    subgraph Signal["信号采集层"]
        Conv["对话完成"] --> Trace["执行轨迹"]
        Feedback["用户反馈"] --> Trace
        AutoScore["自动评分"] --> Trace
    end

    subgraph Evolution["进化引擎"]
        Trace --> Analyzer["轨迹分析器"]
        Analyzer --> SkillGen["Skill 生成器"]
        Analyzer --> MemOpt["记忆优化器"]
        Analyzer --> PromptOpt["Prompt 微调器"]

        SkillGen --> Validator["验证门禁"]
        MemOpt --> Validator
        PromptOpt --> Validator

        Validator --> Gate["质量 + 安全 + 遗忘检测"]
        Gate --> Release["发布控制器"]
    end

    subgraph Harness["Harness 层"]
        Skills["Skill 库（工作空间文件）"]
        Memory["分层记忆（热/温/冷）"]
        Prompt["人格与规则配置"]
        Tools["工具系统（预留）"]
        Control["控制逻辑（预留）"]
    end

    Release --> Skills
    Release --> Memory
    Release --> Prompt
    Skills --> Agent["智能体运行时"]
    Memory --> Agent
    Prompt --> Agent
    Agent --> Conv

    subgraph Meta["元技能层（预留）"]
        MetaConfig["进化参数配置"]
        MetaEvolve["元技能自优化（v2）"]
    end
    MetaConfig --> Analyzer
```

## 组件与接口

### 1. 执行轨迹服务（Execution Trace Service）

从对话完成事件中提取结构化轨迹，为后续 Skill 生成和记忆优化提供训练信号。

```typescript
interface ExecutionTrace {
  id: string
  agentId: string
  conversationId: string
  userInput: string
  reasoningSteps: string[]
  toolCalls: ToolCallRecord[]
  finalReply: string
  feedback?: 'positive' | 'negative' | 'corrected'
  correctionText?: string
  redactionStatus: 'pending' | 'redacted' | 'clean'
  createdAt: Date
}

interface ToolCallRecord {
  name: string
  arguments: Record<string, unknown>
  result: string
  success: boolean
  durationMs: number
}
```

- `createTrace(agentId, conversationData)`：从对话数据创建轨迹
- `annotateFeedback(traceId, feedback, correction?)`：标注用户反馈
- `getTrajectorySummary(agentId, category, limit)`：获取分类轨迹摘要

### 2. Skill 自进化引擎（Skill Evolution Engine）

从执行轨迹中自动发现、生成和验证可复用 Skill。借鉴 EvoSkill 的正负样本分离和并行提案机制。

```typescript
interface Skill {
  id: string
  agentId: string
  name: string
  description: string
  content: string          // 自然语言程序
  version: number
  category: string
  sourceTraceIds: string[] // 来源轨迹
  validationScore: number
  status: 'draft' | 'validated' | 'active' | 'archived'
  filePath: string         // 工作空间中的文件路径
  createdAt: Date
  updatedAt: Date
}

interface SkillPatchProposal {
  skillId?: string         // 已有 Skill 的 ID（优化时）
  name: string
  content: string
  changeSummary: string
  sourceAnalysis: string   // 轨迹分析结果
}

interface SkillValidationResult {
  skillId: string
  baselineScore: number
  candidateScore: number
  regressionDetected: boolean
  forgettingDetected: boolean
  evidence: ValidationEvidence[]
}
```

- `analyzeTrajectories(agentId, category)`：分析同类轨迹，识别成功/失败模式
- `generateSkillProposal(analysis)`：从分析结果生成 Skill 补丁
- `validateSkill(skill, validationSet)`：在冻结验证集上评测 Skill
- `publishSkill(skillId)`：发布通过验证的 Skill 到工作空间
- `archiveSkill(skillId, reason)`：归档失效 Skill

### 3. 分层记忆管理器（Hierarchical Memory Manager）

借鉴 SelfMem 的记忆动作空间和 self-improving-agent 的三层记忆架构。

```typescript
type MemoryTier = 'hot' | 'warm' | 'cold'

interface HierarchicalMemory {
  id: string
  agentId: string
  content: string
  summary: string
  tier: MemoryTier
  importance: number       // 0-1
  accessCount: number
  lastAccessedAt: Date
  category: string
  source: 'conversation' | 'skill' | 'user_correction' | 'auto_extraction'
  promotionHistory: { from: MemoryTier; to: MemoryTier; at: Date; reason: string }[]
}

interface MemoryAction {
  type: 'inspect' | 'write' | 'revise' | 'review' | 'promote' | 'demote' | 'forget'
  targetId?: string
  content?: string
  reason: string
}
```

- `autoPromote(agentId)`：将高频访问的温记忆晋升为热记忆
- `autoDemote(agentId)`：将低频访问的热记忆降级为温记忆
- `autoForget(agentId)`：遗忘过期且低重要性的冷记忆
- `recordCorrection(agentId, correction)`：将用户纠正写入热记忆
- `getRelevantMemories(agentId, query, tokenBudget)`：按相关性和层级加载记忆

### 4. Skill 文件管理器（Skill File Manager）

Skill 以 Markdown 文件形式存储在工作空间 `skills/` 目录下，支持版本化和 diff。

```
workspaces/{agentId}/
├── skills/
│   ├── code-review.md         # 代码审查 Skill
│   ├── api-design.md          # API 设计 Skill
│   └── .skill-meta.json       # Skill 元数据索引
├── personality.md
├── rules.md
└── ...
```

- `writeSkillFile(agentId, skill)`：写入 Skill 文件
- `readSkillFile(agentId, skillName)`：读取 Skill 文件
- `diffSkillVersions(agentId, skillName, v1, v2)`：比较版本差异
- `buildSkillContext(agentId, query)`：根据任务匹配相关 Skill 加载到上下文

### 5. 元技能配置器（Meta-Skill Configurator）

记录和管理进化流程的参数化配置，为后续递归自优化预留接口。

```typescript
interface MetaSkillConfig {
  agentId: string
  skillGenerationStrategy: 'evo_skill' | 'manual' | 'hybrid'
  validationThreshold: number        // 最小提升值
  minTrajectoryCount: number         // 触发 Skill 生成的最小轨迹数
  forgettingDetectionEnabled: boolean
  memoryPromotionThreshold: number   // 晋升访问次数阈值
  memoryDemotionDays: number         // 降级天数阈值
  memoryForgetDays: number           // 遗忘天数阈值
  promptEvolutionEnabled: boolean
  toolEvolutionEnabled: boolean      // 预留
  controlEvolutionEnabled: boolean   // 预留
  updatedAt: Date
}
```

### 6. API 端点

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/agents/:id/evolution/traces` | 列出执行轨迹 |
| POST | `/api/agents/:id/evolution/traces/:traceId/feedback` | 标注轨迹反馈 |
| GET | `/api/agents/:id/evolution/skills` | 列出已进化 Skill |
| POST | `/api/agents/:id/evolution/skills/trigger` | 手动触发 Skill 进化 |
| GET | `/api/agents/:id/evolution/skills/:skillId` | 查看 Skill 详情与版本 |
| POST | `/api/agents/:id/evolution/skills/:skillId/rollback` | 回滚 Skill 版本 |
| GET | `/api/agents/:id/evolution/memory/tiers` | 查看分层记忆状态 |
| POST | `/api/agents/:id/evolution/memory/rebalance` | 手动触发记忆重平衡 |
| GET | `/api/agents/:id/evolution/meta` | 查看元技能配置 |
| PATCH | `/api/agents/:id/evolution/meta` | 更新元技能配置 |
| GET | `/api/agents/:id/evolution/runs` | 列出进化运行 |
| GET | `/api/agents/:id/evolution/runs/:runId` | 查看运行详情与报告 |

### 7. 通知 SSE 事件

| 事件 | 描述 |
|------|------|
| `skill_evolved` | 新 Skill 通过验证并发布 |
| `skill_archived` | Skill 被归档 |
| `memory_rebalanced` | 记忆层级重平衡完成 |
| `evolution_run_completed` | 进化运行完成 |
| `evolution_regression_detected` | 检测到回归 |

## 数据模型

```prisma
model ExecutionTrace {
  id              String   @id @default(cuid())
  agentId         String
  conversationId  String
  userInput       String
  reasoningSteps  String   @default("[]")   // JSON
  toolCalls       String   @default("[]")   // JSON
  finalReply      String
  feedback        String?                   // positive, negative, corrected
  correctionText  String?
  redactionStatus String   @default("pending")
  category        String   @default("general")
  createdAt       DateTime @default(now())
  agent           Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@index([agentId, category, createdAt])
  @@index([agentId, feedback])
}

model EvolvedSkill {
  id              String   @id @default(cuid())
  agentId         String
  name            String
  description     String   @default("")
  content         String
  version         Int      @default(1)
  category        String   @default("general")
  sourceTraceIds  String   @default("[]")   // JSON array
  validationScore Float    @default(0)
  status          String   @default("draft") // draft, validated, active, archived
  filePath        String   @default("")
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  agent           Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@index([agentId, status, category])
  @@index([agentId, name, version])
}

model MemoryRebalanceLog {
  id          String   @id @default(cuid())
  agentId     String
  action      String   // promote, demote, forget, merge
  memoryIds   String   // JSON array
  fromTier    String
  toTier      String
  reason      String
  createdAt   DateTime @default(now())
  agent       Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@index([agentId, createdAt])
}

model MetaSkillConfig {
  id                          String   @id @default(cuid())
  agentId                     String   @unique
  skillGenerationStrategy     String   @default("evo_skill")
  validationThreshold         Float    @default(0.05)
  minTrajectoryCount          Int      @default(3)
  forgettingDetectionEnabled  Boolean  @default(true)
  memoryPromotionThreshold    Int      @default(5)
  memoryDemotionDays          Int      @default(30)
  memoryForgetDays            Int      @default(90)
  promptEvolutionEnabled      Boolean  @default(true)
  toolEvolutionEnabled        Boolean  @default(false)
  controlEvolutionEnabled     Boolean  @default(false)
  updatedAt                   DateTime @updatedAt
  agent                       Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)
}
```

Agent 模型新增关系：

```prisma
// 在 Agent 模型中新增
traces          ExecutionTrace[]
evolvedSkills   EvolvedSkill[]
memoryRebalanceLogs MemoryRebalanceLog[]
metaSkillConfig MetaSkillConfig?
```

## 正确性属性

1. **进化完整性**：每个已发布 Skill 均具有来源轨迹、验证分数和冻结验证集记录。
2. **遗忘检测**：候选 Skill 在历史已通过任务上的表现不低于基线。
3. **租户隔离**：所有进化数据按 `agentId` 过滤，跨智能体访问返回 404。
4. **流式完整性**：进化副作用只在 SSE `done` 事件发出后异步执行。
5. **版本可回滚**：每个 Skill 变更和记忆重平衡均有快照，支持一键回滚。
6. **元技能可观测**：进化参数变更形成可查询的审计链。
7. **信号脱敏**：执行轨迹中的敏感信息在持久化前完成脱敏。

## 错误处理

| 场景 | 行为 |
|------|------|
| 轨迹脱敏失败 | 标记轨迹为 `redaction_failed`，不进入 Skill 生成流程 |
| Skill 验证回归 | 标记 Skill 为 `archived`，保留回归证据 |
| 记忆晋升冲突 | 保留旧条目，合并后记录合并来源 |
| 进化运行预算耗尽 | 标记运行为 `budget_exhausted`，保留已完成结果 |
| 元技能参数非法 | 拒绝变更并返回验证错误 |
| 工作空间写入失败 | 标记 Skill 为 `draft`，下次运行重试 |

## 测试策略

- **单元测试**：轨迹脱敏、Skill 生成逻辑、记忆分层算法、验证门禁判定
- **集成测试**：Skill 文件读写、记忆重平衡、API 授权、版本回滚
- **属性测试**：任意 `agentId` 下的进化数据隔离；遗忘检测的单调性（基线不退化）
- **流式测试**：`done` 先于进化异步调度，调度失败不影响已完成对话
- **回归测试**：固定轨迹集覆盖 Skill 生成、验证、发布和回滚全流程

## 参考资料

[^1]: [Self-Improvements in Modern Agentic Systems: A Survey](https://arxiv.org/abs/2607.13104)，Schmidhuber 团队综述，将 Agent 视为"基础模型 + 操作脚手架"的自适应系统
[^2]: [Self-Evolving Agents with Anytime-Valid Certificates](https://arxiv.org/abs/2607.00871)，SEA 架构，自修改限制在转向适配器中
[^3]: [SARSI: Self-Aware Recursively Self-Improving Agents](https://arxiv.org/abs/2607.12254)，维护机器可读自我模型指导递归改进
[^4]: [EvoSkill: From Atomic Actions to Standard Operating Procedures](https://arxiv.org/abs/2607.07321)，Skill 自进化框架
[^5]: [MetaSkill-Evolve: Recursive Self-Improvement via Two-Timescale Meta-Skill Evolution](https://arxiv.org/abs/2607.07321)，双时间尺度元技能进化
[^6]: [SelfMem: Self-Optimizing Memory for AI Agents](https://arxiv.org/abs/2607.03726)，记忆自优化动作空间
[^7]: [SEAGym: Self-Evolving Agent Gym](https://arxiv.org/abs/2606.17546)，自进化评测环境
[^8]: [翁荔: Harness 自进化](https://finance.sina.com.cn/tech/roll/2026-07-15/doc-inihvytn1206930.shtml)，Harness 层自进化分析
[^9]: [`src/lib/pi-evolution.ts`](../../../src/lib/pi-evolution.ts)：当前对话评分与硬度选择实现
[^10]: [`src/lib/evolution/`](../../../src/lib/evolution/)：已有的受控进化基础设施
