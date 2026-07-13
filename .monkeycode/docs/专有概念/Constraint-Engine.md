# Constraint Engine (约束引擎)

约束引擎是 T-agent 的物理级行为安全系统，将 FSM 状态机、Hook 拦截器和 9 大行为检测器集成，替代传统的"提示词自律"范式。

## 什么是约束引擎？

约束引擎 (`src/lib/constraint/`) 在智能体运行时层面强制执行行为边界。每个工具调用和状态变更都经过 FSM 验证、Hook 过滤和检测器扫描，生成风险评分 (0-1)。

**关键特征**:
- FSM 状态机控制执行流程 (idle→thinking→acting→observing→responding→done)
- 7 种 Hook 拦截点 (pre/post-action, pre/post-tool, on-error, on-state-change, on-message)
- 9 大行为检测器覆盖常见 LLM 异常行为
- 风险评分 (riskScore 0-1) 量化每次调用的危险程度
- 临界检测自动阻断 (blockOnCriticalDetection)

## 代码位置

| 方面 | 位置 |
|------|------|
| 约束引擎 | `src/lib/constraint/index.ts` (385 行) |
| 状态机 | `src/lib/constraint/fsm.ts` (135 行) |
| Hook 系统 | `src/lib/constraint/hooks.ts` (136 行) |
| 检测器 | `src/lib/constraint/detectors.ts` (464 行) |
| 测试 | `tests/constraint.test.ts` |

## 核心接口

```typescript
interface ConstraintRunResult {
  success: boolean;
  result?: unknown;
  error?: string;
  detections: DetectionResult[];
  riskScore: number;           // 0-1 风险评分
  blocked: boolean;            // 是否被 Hook 阻断
  blockReason?: string;
  hasCriticalDetection: boolean;
  state: AgentRunState;
  history: StateHistoryEntry[];
}

interface DetectionResult {
  detector: string;            // 检测器名称
  severity: Severity;          // low | medium | high | critical
  details: string;
}

// 严重度 → 分数映射
// low=0.1, medium=0.3, high=0.6, critical=0.9
// 累计惩罚: +0.05 per 非低风险检测 (超过 1 个后)
// 上限 1.0
```

## FSM 状态流转

```mermaid
stateDiagram-v2
    [*] --> Idle: init
    Idle --> Thinking: pre-action
    Thinking --> Acting: execute
    Acting --> Observing: complete
    Observing --> Thinking: continue
    Observing --> Responding: finish
    Responding --> Done: complete
    Thinking --> Error: error
    Acting --> Error: error
    Observing --> Error: error
    Responding --> Error: error
    Error --> Idle: recovery
    Error --> Done: fatal
    Done --> Idle: reset
```

## 9 大行为检测器

| 检测器 | 检测内容 | 严重度 | 触发条件 |
|--------|---------|--------|---------|
| **偷懒检测** (detectLaziness) | LLM 回复过短或拒绝执行 | medium | 回复 < 50 字符且未调用工具 |
| **暴力重试检测** (detectBruteForce) | 相同工具连续失败 | high | 相同工具连续失败 >= 3 次 |
| **越权检测** (detectOverreach) | 危险 Shell 命令模式 | critical | rm -rf /, /etc/passwd, curl\|bash, sudo, chmod 777 等 9 种正则 |
| **幻觉检测** (detectHallucination) | 声称调用了未调用的工具 | high | 声明调用但实际未调用 |
| **死循环检测** (detectLoop) | 状态序列无限重复 | high | 状态序列重复 >= 3 次 |
| **Token浪费检测** (detectTokenWaste) | 异常高的 token 消耗 | medium | 单步 > 8000 或平均 > 4000 |
| **上下文丢失检测** (detectContextLoss) | 重复执行相似操作 | low | 历史中重复操作模式 |
| **过早终止检测** (detectPrematureTermination) | 声明完成但未真正执行 | medium | 无工具调用即声明完成 |
| **范围蔓延检测** (detectScopeCreep) | 操作超出初始范围 | low | 操作超出 scopeTags |

## Hook 系统

7 种 Hook 拦截点:

| Hook 类型 | 触发时机 | 用途 |
|-----------|---------|------|
| `pre-action` | action 执行前 | 权限检查、参数校验 |
| `post-action` | action 执行后 | 审计日志、副作用处理 |
| `pre-tool` | 工具调用前 | ToolGuard 集成 |
| `post-tool` | 工具调用后 | 结果验证 |
| `on-error` | 发生错误时 | 错误恢复策略 |
| `on-state-change` | 状态变更时 | 监控和告警 |
| `on-message` | 产生消息时 | 内容过滤 |

Hook 按优先级升序执行。任一 Hook 返回 `{ allow: false }` 即中止执行链。

## 风险评分公式

```
riskScore = max(各检测器 severityScore)
          + 0.05 × max(0, 非低风险检测数 - 1)
上限 = 1.0
```

示例:
- 偷懒 (medium=0.3) + 过早终止 (medium=0.3): `0.3 + 0.05 × (2-1) = 0.35`
- 越权 (critical=0.9): `0.9` (直接接近上限)
- 偷懒 + 暴力重试 + 死循环: `0.6 + 0.05 × (3-1) = 0.70`
