# 结果驱动的记忆学习

> 版本：v8.1.4
> 目标：让智能体在不训练模型权重、不依赖模型自评的前提下，根据真实使用结果逐步改善记忆召回、强化与遗忘。

## 1. 设计边界

T-agent 的记忆学习不是在线强化学习，也不会修改基础模型参数。它只处理用户明确提交的 `positive`、`negative`、`corrected` 反馈，并将反馈转化为可解释、可重算的记忆信用。

以下信号不会直接增加记忆效用：

- 模型自己生成的质量评分；
- 记忆被检索或访问的次数；
- 未经用户确认的推测性偏好；
- 其他智能体对共享记忆的反馈。

访问次数仍用于原有记忆治理，但不再单独代表“这条记忆对回答有帮助”。

## 2. 闭环数据流

```text
记忆检索与上下文编译
        │
        ├─ RAG 记忆：使用相关度作为初始归因权重
        └─ 直接记忆兜底：使用注入顺序生成排名权重
        │
        ▼
仅保留实际进入最终提示词的记忆，最多 8 条
        │  memoryId / source / rank / weight
        ▼
ExecutionTrace.retrievalEvidence
        │
        ▼
用户反馈：positive / negative / corrected
        │
        ▼
校验 traceId、agentId 与 memoryId 归属
        │
        ▼
MemoryFeedback（traceId + memoryId 唯一）
        │
        ▼
按智能体汇总 helpfulCredits / harmfulCredits
        │
        ├─ 混合检索排序修正
        ├─ 自动强化 / 降权
        └─ 长期遗忘保护
```

如果 RAG 上下文存在，独立记忆兜底正文不会再次注入，因此这部分记忆也不会进入该轮归因。跨智能体共享经验可以作为证据显示，但反馈只允许更新当前智能体拥有的记忆。

## 3. 信用分配

每条轨迹最多记录 8 条记忆。RAG 路径以检索相关度为原始权重，直接记忆路径以排名衰减生成原始权重；随后在当前智能体拥有的证据集合内归一化：

```text
w_i = raw_i / Σ raw_j
```

因此一轮反馈的总权重为 1，不会因为一次回答引用大量记忆而重复制造多份完整反馈。排名越靠前或相关度越高的记忆承担越多信用，但不会把全部结果简单平均，也不会只奖励第一条。

证据 JSON 示例：

```json
[
  { "memoryId": "cm...", "source": "rag", "rank": 1, "weight": 0.68 },
  { "memoryId": "cm...", "source": "memory_match", "rank": 2, "weight": 0.32 }
]
```

`retrievalEvidence` 不保存记忆正文、用户输入、密钥或其他自由文本，只保存 ID 与归因元数据。

## 4. 效用与排序

对每条记忆，设累计正反馈权重为 `H = helpfulCredits`，负反馈与纠正权重为 `B = harmfulCredits`：

```text
utility = (H + 1) / (H + B + 2)
confidence = min(1, (H + B) / 4)
```

初始效用为 `0.5`。Beta 平滑避免单次反馈把新记忆直接推到极端。

排序时对原始 `importance` 做有界修正：

```text
range = utility >= 0.5 ? 0.2 : 0.4
delta = (utility - 0.5) × range × confidence
rankingImportance = clamp(importance + delta, 0, 1)
```

- 正向反馈最多带来约 `+0.1` 的重要性等效修正；
- 负向反馈最多带来约 `-0.2` 的修正，对错误记忆更保守；
- 返回给界面的 `importance` 仍是数据库原值，`rankingImportance` 只参与本轮评分，不会被持久化；
- 没有反馈时 `delta = 0`，原有 BM25、重要性与时间衰减排序保持不变。

## 5. 强化、降权与遗忘

反馈效用同时进入既有记忆治理：

- `autoPromote()`：高访问量记忆仍可强化，但强有害反馈且低效用的记忆会被排除；累计至少 1 点正向信用的记忆也可进入强化候选。
- `autoDemote()`：具有明确正向证据且效用较高的记忆，不会仅因长期未访问而被常规降权。
- `autoForget()`：具有足够正向证据且效用较高的记忆，不会因时间久、重要性低而被普通批量遗忘。
- 单次负反馈不会直接删除记忆。遗忘仍需同时满足时间、低重要性、未整理等既有条件。

这些规则是保护带而不是强制覆盖：手动编辑的原始重要性、记忆类型、整理状态和原有保留期限仍然有效。

## 6. 幂等与反馈修改

`MemoryFeedback` 对 `[traceId, memoryId]` 建唯一约束。同一轨迹重复提交相同反馈时，会更新当前记录并按该记忆的全部反馈行重新计算累计值，而不是再次追加一份信用。

用户把 `positive` 改为 `negative` 或 `corrected` 时，系统会按新的反馈类型重算：

- 旧正反馈权重从 `helpfulCredits` 中移除；
- 新负反馈权重进入 `harmfulCredits`；
- 不存在“先叠加再反向冲销”造成的重复累计。

当前模型保留每条轨迹—记忆反馈的类型、权重、创建时间和更新时间，可从记忆信用追溯到具体轨迹。删除记忆会级联删除其反馈记录。

## 7. 明确纠正的偏好沉淀

当反馈为 `corrected` 且提供至少 4 个字符的纠正文本时，系统默认：

1. 再次执行敏感信息脱敏；
2. 将长度限制在 1000 字符；
3. 以 `sourceId = traceId` 查找已有纠正记忆；
4. 同一轨迹重复提交时更新原记忆，而不是创建重复偏好。

请求可显式关闭该行为：

```json
{
  "feedback": "corrected",
  "correctionText": "请使用 pnpm 而不是 npm",
  "rememberCorrection": false
}
```

关闭后，反馈仍可更新被引用记忆的效用，也仍可按既有 RSI 流程生成评测候选，但不会创建新的长期纠正记忆。

## 8. API

### 提交轨迹反馈

`POST /api/agents/{agentId}/evolution/traces/{traceId}/feedback`

请求：

```json
{
  "feedback": "positive",
  "correctionText": "",
  "createCandidate": true,
  "rememberCorrection": true
}
```

响应在原有 `trace`、`candidate` 基础上增加：

```json
{
  "memoryLearning": {
    "applied": true,
    "memoryCount": 3,
    "correctionSaved": false
  }
}
```

如果记忆学习因数据库升级滞后等原因失败，反馈和 RSI 候选主流程不会整体失败；响应中的 `memoryLearning.applied` 为 `false`，服务端记录结构化告警。此时应检查数据库结构和服务日志。

### 查询轨迹证据

`GET /api/agents/{agentId}/evolution/traces` 返回 `retrievalEvidence` 字段。RSI 页面会显示该轮引用的记忆数量，并可通过悬停查看各记忆的归因比例。

### 查询记忆效用

`GET /api/agents/{agentId}/memories` 返回：

- `helpfulCredits`
- `harmfulCredits`
- `lastFeedbackAt`

记忆页面展示 Beta 平滑后的反馈效用；原始重要性和访问次数仍分别展示。

## 9. 数据模型与升级

SQLite 与 PostgreSQL schema 已同步新增：

- `ExecutionTrace.retrievalEvidence`，默认 `[]`；
- `Memory.helpfulCredits`、`Memory.harmfulCredits`、`Memory.lastFeedbackAt`；
- `MemoryFeedback` 及 `[traceId, memoryId]` 唯一约束、`[agentId, memoryId]` 索引。

仓库未采用逐版本 SQL migration 目录。现有环境升级时，可按部署方式执行：

```powershell
$env:DATABASE_URL='file:./prisma/dev.db'
npx prisma generate --schema prisma/schema.prisma
npx prisma db push --schema prisma/schema.prisma
```

PostgreSQL 环境使用 `prisma/schema.postgresql.prisma` 和对应 `DATABASE_URL`。受管生产环境应先通过自身迁移流程评审并生成 SQL，再发布应用实例。

## 10. 验证与后续方向

v8.1.4 覆盖以下回归：

- 权重归一化、8 条上限、非法证据过滤与正文不入库；
- Beta 平滑、无反馈不变序、排序修正有界；
- 跨智能体记忆归属校验与共享证据隔离；
- 重复反馈重算、反馈类型变更后的信用冲销；
- 纠正文本按轨迹去重；
- 正反馈记忆的遗忘保护与强有害反馈的强化排除；
- RAG / 直接记忆 / 降级路径的证据选择；
- 反馈 API 的智能体隔离与学习参数传递。

后续可在不放松安全边界的前提下引入：按任务类别拆分效用、时间衰减的信用窗口、离线反事实排序评估，以及面向管理员的单条记忆信用追溯视图。这些能力应先通过冻结数据集对照评测，再影响线上排序。
