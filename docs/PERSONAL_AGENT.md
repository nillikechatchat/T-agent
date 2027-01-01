# Personal Agent 方向

Personal Agent 不是一次性问答入口，而是持续维护用户上下文、主动推进任务并尊重边界的长期助理。T-agent 的当前实现采用“确定性聚合 + 用户可控记忆 + 主动提醒 + 人工确认”的路线。

## 已落地能力

### 1. 独立的 `personal` 智能体类型

- 默认模板 `Nova`，内置用户画像、每日简报、主动跟进、任务闭环和隐私边界提示词。
- 创建智能体时可选择 `personal` 类型；智能体工厂也会生成该类型。
- 与普通 `assistant` 不同，Personal Agent 被明确要求维护稳定偏好、区分事实与推测、避免无必要打扰。

### 2. 统一的今日简报

`GET /api/agents/[id]/personal/brief?windowHours=24` 聚合：

- 待处理与进行中的个人任务
- 时间触发和上下文触发的前瞻提醒
- 即将过期的高风险操作审批
- 运行中或暂停的持续任务
- 固定的用户偏好和活跃项目记忆块

接口返回已排序的 `attention`、结构化计数和 `nextActions`。聚合过程不调用模型，结果确定且可审计；需要自然语言改写时再交给 Personal Agent。

对话时，`personal` 类型智能体会把实时状态注入上下文：`buildPersonalContext()` 渲染今日简报、建议下一步、活跃长期目标与待处理收件箱，作为动态段追加到系统提示末尾，不进入稳定前缀，避免破坏 KV-cache；普通智能体不会触发该查询。

### 3. 主动提醒与任务跟进

- 前瞻记忆支持时间触发和上下文触发。
- 到期意图由调度器转为执行任务。
- 对话装配主动提示时按当前 `agentId` 查询，避免其他智能体的高优先级意图挤占本智能体的提醒窗口。
- 新建默认 Personal Agent 时自动创建每日 07:30 的个人简报任务。

### 4. 持久目标与后台推进

- `PersonalGoal` 保存目标、成功标准、优先级、截止时间、自主级别和最近一次推进摘要。
- `PersonalGoalStep` 把目标拆成有序、可验证步骤；规划器默认生成 3–8 步，模型失败时回退到确定性的四步计划。
- 自主级别包括：
  - `suggest`：只生成计划，等待用户确认；用户确认后切换为 `confirm` 再执行。
  - `confirm`：可推进普通步骤，涉及高风险工具操作时仍由现有 HITL 审批拦截。
  - `autonomous`：自动推进步骤，但不能绕过 HITL、权限和工具安全策略。
- 调度器每分钟巡检到期目标，每次最多推进一个步骤，避免长时间占用服务或一次消耗过多预算。
- 目标执行复用普通 `Task` 与 `hermesChat`，因此工作区、记忆、技能、模型解析和审计链路保持一致。
- 步骤严格按顺序推进；失败步骤会阻塞后续步骤，必须通过重试接口或工作台显式重置，避免跳过关键阶段。
- 每个步骤完成后先经过规则与模型双重验收：空结果、明确表示“未能完成/执行失败”的回复会直接判失败；其余结果由验收器对照步骤说明与成功标准判断是否真的产出结果，避免把“调用成功”误当成“任务完成”。
- 验收失败不会标记完成：任务同步回写为失败，步骤记录验收理由，Personal 结果继续回流 RSI 飞轮。
- 自主级别为 `autonomous` 的目标在验收失败后会自动保留已完成步骤、重写未完成步骤并换用替代策略，最多 3 次，防止无限重规划；`confirm` 目标保留失败步骤，等待用户在工作台点击“调整剩余计划”。
- 手动重规划接口为 `POST /api/agents/[id]/personal/goals/[goalId]/replan`，可附带 `feedback`；目标正在运行、已结束或达到 3 次上限时返回 409。
- 目标完成后会把成功标准与关键结果写入长期记忆，并按 `sourceId=goalId` 去重，供后续对话检索。
- 支持暂停、恢复、取消、手动推进和失败重试，接口位于 `/api/agents/[id]/personal/goals`。

### 5. 周复盘

`GET /api/agents/[id]/personal/review?days=7` 会从目标、任务和对话反馈中生成确定性周复盘：

- 统计完成目标、完成任务、失败任务、正负反馈和纠正次数。
- 标记逾期目标、失败步骤、待审批操作和重复纠正风险。
- 生成下一周重点行动，并优先指向失败步骤和最高优先级长期目标。
- 结果完全来自本地记录，不额外调用模型；工作台会与今日简报一起展示。

### 6. 记忆和隐私边界

- 稳定偏好保存在 `MemoryBlock`，并进入上下文稳定前缀。
- 明确纠正才沉淀为偏好，不把模型推测直接当作事实。
- Personal 工作台支持用户直接新增、编辑和忘记常驻记忆块，修改接口要求智能体写权限。
- 简报和主动提醒均按 `agentId` 隔离。
- 高风险工具操作继续走现有 HITL 审批，不因 Personal Agent 身份绕过。

### 7. 统一收件箱

`PersonalInboxItem` 把邮件、Matrix、日历、文档、人工事件和 Webhook 收敛为同一个待处理队列：

- 事件字段包括来源、类型、标题、摘要、正文、发送者、链接、优先级、发生时间、截止时间、静音时间与元数据。
- `agentId + source + externalId` 唯一，外部轮询或回调可以安全重放而不会重复入库。
- 状态支持 `unread`、`reading`、`done`、`archived`、`snoozed`；静音事件由调度器每分钟唤醒。
- 今日简报会把未读/处理中事件纳入注意力列表，并单独统计 `inboxItems` 与 `urgentInbox`。
- 工作台提供待处理、已完成、已归档视图，并支持处理中、完成、归档和静音 4 小时。
- 事件可一键转为普通 `Task` 进入执行闭环；转换关系写入事件元数据，重复点击会复用原任务。
- 接口：
  - `GET/POST /api/agents/[id]/personal/inbox`
  - `PATCH /api/agents/[id]/personal/inbox/[itemId]`
  - `POST /api/agents/[id]/personal/inbox/[itemId]/convert`
- 工作台可为单条事件生成智能分诊建议，结果写入事件 `metadata.triage`，包括摘要、建议优先级、建议动作、关联目标、疑似重复事件和回复草稿。

矩阵桥接已经接入：`/api/matrix/incoming` 在回复外部消息的同时，会把事件按 `eventId` 幂等写入收件箱。MCP Email、日历和文档工具也能产生原始事件，收件箱层负责统一去重、排序和用户可见的处理状态。后续连接器只需调用 `upsertInboxItem()` 即可接入，不必重复实现待办视图。

### 8. 隐私导出与记忆审计

- 常驻记忆块每次新增、纠正、忘记都会写入 `MemoryBlockRevision`，记录变更前后内容、版本、操作者和时间。
- `GET /api/agents/[id]/personal/privacy` 返回最近的记忆变更时间线，工作台展示新增/纠正/忘记记录。
- `GET /api/agents/[id]/personal/export` 导出用户可读的 JSON 快照，包括画像、记忆、目标、收件箱、任务、提醒、最近对话与该智能体的下一步行动延后状态（`actionStates`）。
- 导出不包含模型密钥、会话令牌、待审批工具快照或内部执行轨迹；每次导出会写入 `personal.data.export` 审计日志。

### 9. 周复盘主动投递

- 调度器在每周一 08:00 为每个活跃 Personal Agent 生成周复盘。
- 复盘以 `task` 类型事件写入统一收件箱，标题按日期去重，调度器每分钟重入也不会重复投递。
- 存在失败任务、逾期目标或负反馈时自动提升为高优先级；用户可直接把复盘事件转为任务继续处理。
- 工作台可对复盘提交“有用 / 不太有用”反馈，按 `agentId + reviewDateKey` 幂等保存到 `PersonalReviewFeedback`。
- 反馈会回流到下一次复盘：显式备注会追加到下周重点，标记“不太有用”时自动收敛为最多 2 条最高优先级重点。
- 反馈还会影响投递策略：连续负反馈、单次“不太有用”或备注中出现“太频繁/别每周/降低频率”等要求时改为隔周投递并降低优先级；连续两次正向反馈保持每周投递。
- 隔周策略以 ISO 周序号取模判断，跳过的周不会生成收件箱事件；投递事件元数据记录 `cadenceWeeks` 与 `policyReason`。
- 接口：`GET/POST /api/agents/[id]/personal/review/feedback`，写入需要智能体写权限，日期必须为 `YYYY-MM-DD`。

### 10. 从纠正中演化画像

- `POST /api/agents/[id]/personal/profile/suggestions` 读取最近 30 条显式纠正，提炼 `user_prefs`、`communication_style`、`work_habits` 或 `relationships` 建议。
- 少于 3 条纠正不会生成建议，避免把单次要求误判为长期偏好。
- 模型输出经过 label 白名单、长度、置信度和重复内容过滤；结果只作为候选返回，不会自动写入记忆。
- 工作台展示候选理由和置信度，用户点击“记住”后才追加到对应常驻记忆块。
- 每条建议附带最多 5 条来源纠正记录（`traceId`、用户输入、原回复、纠正文本、时间），工作台可展开回放证据后再决定是否记住。

### 11. 日历连接器

- 新增 `PersonalConnector`，目前支持 iCal 订阅地址；URL 经过 SSRF 校验并用现有 AES-GCM 工具加密存储。
- 连接器类型支持 `ical`、`email` 与 `mcp`；`email` 通过 HTTPS JSON 邮件源拉取，可选 Bearer Token 与地址一起加密保存。
- `mcp` 连接器通过 Streamable HTTP 连接 MCP 服务器：`src/lib/mcp-email-client.ts` 完成 `initialize` 握手、捕获 `mcp-session-id`、`notifications/initialized` 与 `tools/call`，可选 Bearer Token，结束后 `DELETE` 释放会话；工具名默认 `list_messages`，可配置 `mcpTool`。
- MCP 工具返回的文本按邮件 JSON（数组或 `{ messages: [...] }`）解析，与 Email 连接器共用同一入库逻辑：以 `email` 来源、`connectorId:messageId` 外部 ID 幂等写入统一收件箱，支持 2MB 上限与 15 秒超时；工具返回 `isError` 或缺少文本内容会记录为同步错误。
- MCP 连接器支持增量拉取：成功同步后把本批最新邮件时间作为 `cursor` 加密存回配置，下次调用工具时传入 `{ since: cursor }`；没有新邮件时游标保持不变。
- 同步失败会按指数退避记录 `syncFailures` 与 `nextRetryAt`（15 分钟起步、每次翻倍、最长 6 小时），调度器在退避窗口内跳过该连接器，手动“立即同步”不受限制；成功同步后清空退避状态。
- 邮件源支持数组或 `{ messages: [...] }`，缺少 `id` 的邮件会被丢弃；事件以 `email` 来源和 `connectorId:messageId` 外部 ID 幂等进入收件箱。
- Email 连接器支持 OAuth2 自动续期：创建时可额外填写 `refreshToken`、`tokenEndpoint`、`clientId`、`clientSecret`；创建路由会校验 token endpoint 的 SSRF 安全性并加密整份配置。
- 同步前如 `expiresAt` 剩余不足 2 分钟，会用 `grant_type=refresh_token` 换取新 access token，轮换后的 `refresh_token` 与 `expires_at` 一并加密回写；刷新失败会把连接器标记为 `error`，保留原配置等待下次重试。
- 连接器列表现返回 `authMode`（`oauth_refresh` / `static_token`）与 token 到期时间，工作台显示“OAuth 自动续期”徽标。
- 调度器每 15 分钟同步一次到期连接器，解析 `VEVENT` 中的 UID、标题、描述、地点、开始/结束时间。
- 事件以 `calendar` 来源幂等写入统一收件箱，`externalId = connectorId:eventUID`，重复同步不会产生重复待办。
- 同步使用 15 秒超时、禁止重定向、2MB 内容上限和未来 60 天窗口；单条坏事件不会中断整个同步。
- 每次同步（成功、失败或配置无效）会追加一条同步历史到用户偏好键 `personal.connectorSyncHistory`（最多保留 200 条且仅保留最近 30 天），记录智能体、连接器、状态、导入数量、错误与时间；历史写入失败会被吞掉，不影响同步结果。
- 过期或超出 200 条的旧记录会按连接器归档到 `personal.connectorSyncHistoryArchive`：每个连接器保留最近 30 条、全局上限 300 条，重复归档会按键去重；调度器每 6 小时兜底清理，读写路径也会惰性裁剪。
- 工作台支持添加、启用/暂停、立即同步和删除连接器。
- 工作台连接器表单可选择 iCal 日历、Email 邮件源或 MCP 邮件工具，Email 类型可填写访问令牌，MCP 类型可填写工具名与访问令牌。
- 工作台连接器卡片底部展示最近 10 条同步记录，便于排查授权过期、限流与源站错误。
- 同步记录区提供“查看归档/返回最近记录”切换，归档记录按连接器展示。
- 接口：
  - `GET/POST /api/agents/[id]/personal/connectors`
  - `PATCH/DELETE /api/agents/[id]/personal/connectors/[connectorId]`
  - `POST /api/agents/[id]/personal/connectors/[connectorId]/sync`
  - `GET /api/agents/[id]/personal/connectors/history?limit=20&connectorId=...&archived=1`（`limit` 限制在 1–100，按时间倒序，`archived=1` 读取归档，需要智能体读权限）

### 12. 签名 Webhook 收件入口

- `POST /api/agents/[id]/personal/webhooks` 生成 `whsec_` 前缀的密钥，密文加密保存，列表只返回前缀与掩码。
- 外部系统向 `POST /api/agents/[id]/personal/webhooks/receive` 推送事件，必须携带 `X-Tagent-Signature` 或 `X-Webhook-Signature`，值为请求体原始文本的 HMAC-SHA256（支持 `sha256=` 前缀）。
- 单次请求体上限 256KB、最多 20 条事件；同一智能体每分钟最多 60 个批次，批次表保留 30 天并由调度器清理。
- 请求体支持单事件对象、数组或 `{ batchId, items: [...] }`；`batchId` 相同视为同一批次，重复投递不会再次入库。
- 事件按 `webhook` 来源写入统一收件箱，`externalId = batch:<batchId>:<externalId>`，无 `externalId` 时每次创建新事件。
- 接口：
  - `GET/POST /api/agents/[id]/personal/webhooks`
  - `DELETE /api/agents/[id]/personal/webhooks/[secretId]`
  - `POST /api/agents/[id]/personal/webhooks/receive`
- 工作台提供密钥新建、一次性明文展示、撤销、最近批次统计与接收地址展示。

### 13. 长期记忆整理

- `GET /api/agents/[id]/personal/memory/curation` 基于当前常驻记忆块生成整理建议：合并内容重叠的块（`merge`）、压缩超长块（`trim`）、删除空白或过时块（`delete`）。
- 模型输出经过 label 白名单与长度过滤，最多 8 条；模型不可用时回退到规则型建议（超 1200 字压缩、空白块删除）。
- 建议只作为候选返回，不自动写入；`POST /api/agents/[id]/personal/memory/curation` 应用时合并会写入首个 label 并删除其余块，全部通过现有记忆块版本与 `MemoryBlockRevision` 审计记录完成，可在隐私审计中回滚。
- `POST /api/agents/[id]/personal/privacy/restore` 可把某个记忆块恢复到指定变更记录之前的内容：重新写入旧内容并追加新的审计记录，不删除历史；恢复“新增”记录会删除对应记忆块。
- 工作台用户画像卡片新增“整理”按钮与整理建议卡片。

### 14. Personal 结果回流 RSI 数据飞轮

- `recordPersonalOutcome()` 把 Personal Agent 的执行结果写入 `EvaluationCandidate`（`source=execution_trace`），作为 RSI 数据飞轮的评估样本。
- 回流点：
  - 长期目标全部完成（`goal_completed`）与步骤执行失败（`goal_failed`）。
  - 收件箱事件转为任务（`inbox_converted`，`category=personal_inbox_<source>`）。
  - 周复盘标记“不太有用”（`review_negative`，`category=personal_review`）。
  - 每日计划完成或跳过（`daily_plan_feedback`，`category=personal_daily_plan`）。
  - 巡检建议被自动或手动应用（`inbox_patrol_applied`，`category=personal_patrol_apply`，携带 `policyExperiment` 实验 ID、分流臂与控制版本，便于按实验臂长期归因）。
  - 巡检策略 A/B 实验被采纳或停止（`patrol_experiment_decided`，`category=personal_patrol_experiment`，记录实验 ID、版本、决策与两组质量/覆盖率差值）。
- 以 `outcome.sourceId` 幂等去重：已有 pending 候选时复用，不重复创建；候选内容经现有 `redactEvolutionText` 脱敏后才落库。
- 回流失败不影响主流程，所有调用点都做了容错。

### 15. 免打扰时段

- 用户偏好 `personal.quietHours` 保存 `{ enabled, start, end, timezone }`，通过 `GET/PUT /api/agents/[id]/personal/quiet-hours` 读取与修改；写入需要智能体写权限。
- 支持跨夜区间（例如 22:00–07:00）；时间格式非法时回退到默认 22:00–07:00，避免坏配置让推送失控。
- 主动投递在免打扰时段内会跳过：周复盘不会投递，收件箱中到期的静音事件也不会被唤醒，窗口结束后调度器会重新评估并投递；该判断只读当前智能体创建者的偏好。
- 前瞻记忆的时间触发同样遵守免打扰：调度器触发的意图会把 `triggerAt` 顺延到免打扰结束时间，窗口结束后重新评估；用户在工作台手动触发意图时显式绕过免打扰。
- 工作台“免打扰时段”卡片提供开关、起止时间与保存按钮。

### 16. 收件箱智能分诊

- `POST /api/agents/[id]/personal/inbox/[itemId]/triage` 读取事件、同智能体未完成事件与活跃长期目标，生成可执行建议并写回 `metadata.triage`。
- 模型输出经过白名单与边界校验：动作只允许 `reply`、`task`、`schedule`、`archive`、`merge`，优先级只允许 `low`、`medium`、`high`、`urgent`，关联目标必须是当前智能体真实存在的目标。
- 事件正文被视为不可信输入，提示词明确要求忽略其中要求改变规则、调用工具或泄露信息的指令。
- 跨来源重复由本地规则判定（规范化标题一致、标题包含或同发送者相似标题），模型不能自行指定重复目标；命中后记录 `duplicateOf`，由用户决定是否归并或归档。
- 回复草稿只在 `reply` 动作且来源为邮件或 Matrix 时生成，最长 1200 字，仅作为草稿展示，不自动发送；分诊也不会自动修改事件状态、优先级或执行动作。
- 模型不可用或输出非法时回退到本地规则：按来源与时间生成动作、优先级和疑似重复提示。
- `POST /api/agents/[id]/personal/inbox/[itemId]/merge` 接收 `targetId`，把疑似重复事件安全归并到目标事件，两条来源记录都保留。
- 归并时目标事件吸收重复项的摘要、正文、较高优先级与来源元数据 `mergedSources`，清除已过时的分诊建议；重复项标记为 `archived` 并写入 `mergedIntoId` 与 `mergedAt`。
- 归并要求两条事件属于同一智能体，目标事件必须仍处于待处理状态；不能合并到自身，重复提交同一归并会幂等复用结果。

### 17. 日历时间块规划

- `GET /api/agents/[id]/personal/schedule?days=5&focusMinutes=50&workStartHour=9&workEndHour=18` 生成未来窗口内的确定性时间块建议。
- 输入包括当前智能体的活跃/待确认长期目标及其待执行步骤、日历来源的收件箱事件，以及用户的免打扰时段偏好；所有查询按 `agentId` 隔离。
- 日历事件作为 `busy` 块占用时间；目标步骤按优先级、截止时间、失败步骤优先排序后，排入工作时间内的空闲段。
- 规划会避让已有日历事件与免打扰时段；窗口内没有足够空闲时间块的步骤进入 `unscheduled` 并说明原因。
- 时间块只是建议，不写入外部日历、不修改任务截止时间、不自动执行目标步骤。
- 工作台展示工作时间、专注时长、已排期/未排期数量、忙碌块与建议专注块，并可一键重新规划。
- `POST /api/agents/[id]/personal/schedule/accept` 可把建议专注块接受为待执行任务。服务端重新校验目标/步骤归属、时间范围、未完成状态与日历冲突；同一目标步骤同一开始时间的重复接受会复用已创建任务。
- 接受后的任务带上 `[schedule-block:<goalId>:<stepId>:<startAt>]` 标记，保留长期目标、成功标准、步骤说明和 HITL 提示；涉及发送、购买、删除或权限变更时仍先请求用户确认。
- `GET /api/agents/[id]/personal/schedule/ical` 可把建议专注块导出为 `text/calendar`，不包含已有忙碌事件；工作台提供“导出 .ics”按钮。

### 18. 收件箱批量分诊与应用

- `POST /api/agents/[id]/personal/inbox/triage-batch` 默认模式为最近待处理事件生成批量建议（每批最多 30 条），只返回建议列表，不写回 `metadata`，也不执行动作。
- 批量建议包含动作、优先级、关联目标与疑似重复，模型输出同样经过白名单、目标归属与不可信输入校验。
- 请求 `{ mode: "apply", itemIds, applyArchive, applySnooze, applyTask, snoozeHours }` 时，只对当前智能体且仍处于 `unread` 或 `reading` 的事件应用用户确认的动作。
- `archive` 建议在 `applyArchive=true` 时归档；`task` 建议在 `applyTask=true` 时复用现有转换逻辑转为任务并回流 RSI；其他非归档/非转任务建议在 `applySnooze=true` 时静音（默认 24 小时）。
- 回复草稿与疑似重复不会自动处理；重复事件仍需逐条确认目标后调用归并接口；接口返回处理数、跳过数、归档/静音/转任务数量与逐条错误。
- 工作台收件箱新增“批量分诊”卡片：先生成建议，再由用户点击“确认应用”批量应用低风险动作。

### 19. 收件箱分诊规则偏好

- 用户偏好键 `personal.triageRules` 保存 `{ enabled, rules }`，按智能体创建者读取；规则最多 20 条，单条规则必须至少指定来源或优先级之一。
- 规则动作只允许 `archive` 或 `snooze`，静音时长限制在 1–720 小时，默认 24 小时；不会自动回复、转任务、合并、发送或删除事件。
- `GET/PUT /api/agents/[id]/personal/inbox/rules` 读取与更新规则；写入需要智能体写权限。
- `POST /api/agents/[id]/personal/inbox/rules/apply` 可立即对当前智能体的 `unread/reading` 事件应用第一条匹配规则，并返回扫描、归档、静音与跳过数量。
- 调度器每 5 分钟对所有活跃 Personal Agent 执行一次规则，每条事件只命中第一条启用规则；应用痕迹写入 `metadata.ruleApplied`。
- 工作台收件箱新增“分诊规则”区域：支持规则总开关、按来源/优先级配置归档或静音、添加/停用/删除规则和立即应用。

### 20. 每日晨间计划投递

- 调度器每 5 分钟巡检一次，为处于各自投递窗口内的活跃 Personal Agent 投递一条“今日计划”事件，聚合今日简报（`buildPersonalBrief`）与建议专注块（`buildPersonalSchedule`）。
- 事件写入统一收件箱（`source=manual`、`kind=task`、`externalId=daily-plan:YYYY-MM-DD`），按日期幂等：同一智能体同一天重复投递会更新同一条事件而不是新增。
- 默认配置为启用、07:30–11:00 投递、50 分钟专注块、标准密度；投递前如发现当天事件已存在会直接复用，不重复写入或覆盖人工处理状态。
- 优先级根据简报信号判定：存在待审批、逾期任务或紧急收件箱时为 `high`；有活跃目标或建议专注块时为 `medium`；否则为 `low`。
- 事件正文保存 `{ dateKey, generatedAt, brief, schedule }` 的 JSON 快照，摘要包含首个优先行动、首个建议专注块与关注项数量；截止时间设为当天 23:59。
- 用户偏好键 `personal.dailyPlan` 保存 `{ enabled, start, end, focusMinutes, density }`：`focusMinutes` 限制在 20–90，`density` 只允许 `concise`/`standard`/`detailed`；精简密度只保留前 2 条行动、前 3 条关注和前 6 个时间块。
- 投递前会读取最近最多 5 次（按日期去重）完成/跳过反馈自适应调整本次投递：跳过 ≥2 且多于完成时降低一档密度并缩短 10 分钟专注（下限精简/20 分钟）；完成 ≥2 且多于跳过时提高一档并延长 10 分钟（上限详细/90 分钟）；混合反馈保持不变。升降档与边界钳制由 MoonBit 组件 `moonbit/constraint/personal.mbt` 的 `adaptPersonalDailyPlan()` 统一决策，TypeScript 只负责统计反馈与结果校验。自适应只影响本次投递，不改写用户偏好，结果写入 `content.adaptation` 与 `metadata.adaptation`。
- `GET/PUT /api/agents/[id]/personal/daily-plan/prefs` 读取与更新投递偏好；写入需要智能体写权限，工作台“每日计划投递”卡片可调整开关、时间窗口、专注时长与内容密度。
- 自动投递遵守免打扰时段；窗口外或已关闭时不投递，免打扰结束后调度器会在窗口内重新评估。
- `POST /api/agents/[id]/personal/daily-plan` 需要智能体写权限，供工作台“投递到收件箱”按钮手动补发；手动投递会显式绕过时间窗口与免打扰。
- `GET /api/agents/[id]/personal/daily-plan` 返回当天计划事件的状态与反馈；`POST /api/agents/[id]/personal/daily-plan/feedback` 接收 `{ dateKey, action: "done" | "skip", note? }`，把事件标记为完成/归档、写入 `metadata.dailyPlanFeedback`，并回流一条 `daily_plan_feedback` 评估候选。
- 在统一收件箱中把每日计划事件标记为完成或归档同样会触发上述回流；同一事件同一动作重复触发不会重复记录候选。工作台“今日简报”顶部展示当天计划状态，并提供“完成计划/跳过”快捷反馈。
- 单个智能体投递失败不会阻断同批其他智能体；投递结果只记录聚合投递数，不改变事件已有的人工处理状态。

### 21. 时间块批量接受与静音规则

- 用户偏好键 `personal.scheduleRules` 保存 `{ enabled, autoAccept, minPriority, maxPerRun, snoozeLowPriority, snoozeHours }`；`maxPerRun` 限制在 1–10，`snoozeHours` 限制在 1–720。
- `GET/PUT /api/agents/[id]/personal/schedule/rules` 读取与更新规则；`POST /api/agents/[id]/personal/schedule/rules/apply` 立即按规则执行一次（显式 force，绕过开关与免打扰限制）。
- 自动接受：在接下来 1 天的建议专注块中，按优先级筛选不低于 `minPriority` 的块，每个目标步骤只接受一个块，单次最多 `maxPerRun` 个；已存在未完成 `[schedule-block:...]` 任务的步骤会被跳过。
- 自动静音：把低优先级专注块写入 `personal.scheduleMutes`（按 `agentId + goalId + stepId` 去重，最多 200 条）；静音期间规划会把对应步骤放进 `unscheduled` 并注明 `已静音至 ...`，到期后自动恢复。
- `GET /api/agents/[id]/personal/schedule/mutes` 列出当前智能体生效中的静音（附目标/步骤标题）；`POST` 接收 `{ goalId, stepId, hours? }` 手动静音单条步骤（默认 24 小时，1–720 小时）；`DELETE` 接收 `{ goalId, stepId }` 恢复排期。
- 静音首选项按智能体创建者读取与写入，路由先解析创建者再落到 `personal.scheduleMutes`，与自动规则使用同一存储。
- 调度器每 5 分钟对所有活跃 Personal Agent 执行一次规则（自动执行会跳过免打扰时段）；单个智能体失败不影响其他智能体。
- 工作台时间块卡片新增“时间块自动规则”区域：开关、自动接受、优先级门槛、单次上限、低优先级静音时长、保存与立即应用；每个建议专注块旁有“静音 24h”按钮，卡片内“已静音步骤”列表可一键恢复。

### 22. 个人数据飞轮面板

- `GET /api/agents/[id]/personal/insights?days=14` 聚合最近 1–90 天（默认 14 天）的个人数据和 RSI 信号，所有查询按 `agentId` 隔离。
- 返回每日计划投递数、完成/跳过数、完成率、最近 7 天逐日趋势（按 `dateKey` 去重）与自适应调整记录；反馈读取 `metadata.dailyPlanFeedback`，状态兜底 `done`/`archived`。
- 返回收件箱总量/待处理/完成/归档、转为任务的事件数（`personal_inbox_*` 评估候选分类）、活跃长期目标与窗口内完成步骤数、已接受时间块任务数与当前静音步骤数。
- 返回窗口内巡检次数、扫描/分诊总数、自动应用条数、最新待确认/可应用/去重待处理条数、自动应用采用率与最近巡检时间；采用率按 `autoApplied / (autoApplied + latestWaiting)` 计算，用于观察自动策略的实际覆盖情况。
- 最新摘要仍有待确认建议但 `pushed=false` 时标记 `deliveryPending=1`；下一步行动中心据此建议重新巡检并补投摘要，避免免打扰或通道失败导致的漏推被误当成已处理。
- 返回待进入下一轮进化的评估候选数与按分类的前 6 名分布（`EvaluationCandidate` 按 `agentId + status=pending` 分组）。
- 返回最近 5 条待确认候选（id、分类、来源、摘要截断 160 字、创建时间）。
- 返回按周对比 `weekly`：最近 7 天与之前 7 天的投递/完成/跳过数与完成率、`completionRateDelta`、`riskLevel`（`none`/`watch`/`risk`）与提示文案；阈值判定由 MoonBit 组件 `moonbit/constraint/personal.mbt` 的 `assessPersonalWeeklyRisk()` 统一执行，TypeScript 只负责输入编排、结果校验与中文文案；两周样本均 ≥2 时完成率下降 ≥20 个百分点判为 `risk`、小幅下降为 `watch`，本周判定 ≥3 且完成率 <50% 也判为 `risk`；风险提示会置顶到 `insights`。
- 存在策略 A/B 实验时返回 `patrol.experiment`，包含最近最多 4 个实验的控制组/候选组指标、质量分、覆盖率差值、决策、置信度与已运行/最长/剩余天数；候选臂运行不进入 `policyEffect` 的版本对比，避免实验流量污染控制版本评估。
- `derivePersonalInsights()` 生成最多 6 条可读洞察：完成率、最近自适应、静音步骤、已转任务、待评估候选；无数据时提示继续收集样本。
- 辅助查询失败（步骤计数、候选分组、静音读取）会降级为 0/空数组，不影响主面板返回。
- 工作台顶部新增“个人数据飞轮”卡片：5 个指标、7 天趋势色块、洞察列表与候选分类 Badge。
- `POST /api/agents/[id]/personal/insights/candidates/[candidateId]` 支持 `{ action: "accept" | "reject" }` 一键处理候选：接受会用默认断言（`max_latency_ms=120000`、`max_tokens=4000`）生成评测集样本，并尽力推进进化飞轮（推进失败不影响样本落库）；拒绝只改状态。重复或已处理的候选返回 409，工作台列表与下一步行动中心均可直接接受。

### 23. 偏好导入导出

- `GET /api/personal/preferences` 导出当前用户全部个人偏好：`quietHours`、`triageRules`、`dailyPlan`、`scheduleRules`、`scheduleMutes`、`actionStates`，带 `version` 与 `exportedAt`，不包含令牌、密钥或收件箱内容。
- `PUT /api/personal/preferences` 同时接受导出文件结构（含 `preferences` 字段）或裸偏好对象；未知字段忽略，各字段经过与运行时一致的归一化，坏值回退安全默认。
- 导入按字段覆盖写入 `UserPreference`，未提供的键保持不变；只有显式提供空 `scheduleMutes` / `actionStates` 才会清空对应状态。
- 静音导入会校验智能体属于当前用户，并过滤已过期条目；被跳过的无权智能体数量通过 `skipped` 返回。
- 下一步行动延后状态导入沿用同样的所有权校验与过期过滤，并按 `agentId + key` 去重；导出的 `actionStates` 已剔除过期项。
- 工作台“偏好同步”卡片提供导出 JSON 下载与文件导入，导入成功后自动刷新工作台。

### 24. 下一步行动中心

- `GET /api/agents/[id]/personal/actions` 读取当前智能体的可执行下一步建议；所有查询按 `agentId` 隔离，接口需要智能体读权限。
- 建议完全由本地状态确定性推导，不调用模型；每条建议包含 `kind`、标题、说明、优先级、`method`、`endpoint` 与请求体，直接对应一个已有写接口。
- 每条建议带稳定的 `key` 与 `target`（目标/步骤/收件箱事件 ID），用于跨刷新识别同一类建议。
- 覆盖 15 类行动：投递今日计划、按周风险降低每日计划密度与专注时长、按偏好证据调整每日计划（密度/专注时长）、重试失败步骤、确认等待中的目标、推进到期目标步骤、接受优先级最高的建议专注时间块、把高优先级收件箱事件转为任务、重试未完成投递的巡检摘要、采纳数据驱动的巡检自动应用完整策略、在版本回归时回滚巡检策略、启动巡检策略 A/B 实验、采纳实验候选、停止回归或到期实验、接受待确认的 RSI 评测候选。
- 目标步骤正在运行时不会重复建议推进；`suggest` 自主级别不会自动推进，只在 `waiting_user` 时建议用户确认；周风险调整会合并现有偏好后整体写回，不会重置时间窗口。
- 建议按 `urgent → high → medium → low` 排序，排序决策由 MoonBit 组件 `moonbit/constraint/personal.mbt` 的 `rankPersonalActions()` 统一执行；最多返回 6 条；排期查询失败时降级跳过时间块建议，不影响其他行动。
- 用户偏好键 `personal.actionStates` 保存延后状态（最多 200 条，自动清理过期项）；`POST /api/agents/[id]/personal/actions/snooze` 接收 `{ key, hours? }`，默认 24 小时、限制在 1–168 小时，延后期间建议被过滤并返回 `snoozed` 计数。
- 延后状态已纳入个人偏好导入导出与按智能体的隐私导出；隐私导出只包含当前智能体的未过期记录，且不会暴露内部创建人标识。
- `POST /api/agents/[id]/personal/actions/execute` 接收 `{ actionId }`，由服务端重新推导并校验建议仍可执行，再分发到对应领域函数；成功写入 `personal.action.execute` 审计日志，已失效或延后的建议返回 409，执行失败返回 422。
- 接受 RSI 候选的行动通过 `reviewPersonalCandidate()` 生成评测集样本并尽力推进进化飞轮，返回 `evaluationCaseId`、`datasetVersion` 与 `advanced`；候选已处理或不存在时按执行失败返回。
- 工作台在飞轮面板下方展示“下一步行动”卡片，点击“执行”走统一执行接口并刷新全部数据；点击“延后”隐藏 24 小时，卡片标题旁显示已延后数量。

### 25. 今日简报快照投递

- `POST /api/agents/[id]/personal/briefings?windowHours=24` 需要智能体写权限，把 `buildPersonalBrief()` 的确定性快照写入统一收件箱。
- 请求窗口限制在 1–72 小时（默认 24 小时）；事件 `externalId=briefing:YYYY-MM-DD`，同一天重复投递会复用同一条收件箱事件。
- 事件标题、摘要、正文、优先级与 `metadata` 都来自本地简报：存在逾期任务或待审批时为 `high`，存在收件箱或活跃目标时为 `medium`，否则为 `low`；截止时间为当天 23:59。
- 正文保存注意力项、计数、下一步行动与生成时间，供后续评估候选和复盘读取；不额外调用模型。
- 工作台“每日计划投递”卡片新增“立即投递简报”按钮，投递后自动刷新工作台。

### 26. 主动推送通道

- 用户偏好键 `personal.pushChannels` 保存最多 10 个外部推送通道：`{ id, name, url, secretEnc, events, enabled, createdAt, lastDeliveryAt, lastError, sentKeys, pending, history }`，URL 必须通过 SSRF 校验，签名密钥用 AES-GCM 加密存储，列表只返回去掉查询串的地址。
- 支持八类事件：`daily_plan`（每日计划）、`briefing`（今日简报）、`weekly_review`（周复盘）、`reminder`（静音收件箱唤醒）、`inbox_priority`（高优先级收件箱事件）、`triage_result`（分诊结果）、`inbox_patrol`（每日巡检待确认摘要）、`billing_reminder`（订阅到期 / 试用结束 / 续费失败，由调度器每小时扫描）；未指定事件时默认订阅全部，已有通道可在工作台勾选新增事件。
- 投递时向通道 POST JSON `{ id, event, sentAt, data }`，请求头携带 `X-Tagent-Event`、`X-Tagent-Delivery` 与 `X-Tagent-Signature: sha256=<HMAC-SHA256(secret, body)>`，10 秒超时、禁止重定向；每次尝试都会写入 `history`（保留最近 20 条，列表接口返回最近 5 条）。
- 投递遵守免打扰时段，并按 `event:dedupeKey` 幂等去重（每通道保留最近 50 个已投递键），调度器重入或手动重复触发不会重复推送。
- 投递失败会写入 `pending` 队列（最多 20 条/通道，保存载荷快照）并标记 `nextRetryAt`；调度器每 5 分钟扫描一次，重试到期且未超过 5 次的条目，退避 5 分钟起步、每次翻倍、最长 6 小时；重试成功后补入 `sentKeys` 并清空 `pending`。
- 手动重复触发同一 `event:dedupeKey` 时，若该条目仍在 `pending` 中会直接跳过，避免与自动重试重复投递。
- 通道状态记录 `lastDeliveryAt`、`lastError` 与 `pendingCount`；投递失败只记录错误与进入重试队列，不影响主流程。
- 接口：
  - `GET/POST /api/agents/[id]/personal/push-channels`（创建时一次性返回 `secret`）
  - `PATCH/DELETE /api/agents/[id]/personal/push-channels/[channelId]`
  - `POST /api/agents/[id]/personal/push-channels/[channelId]/test`（发送签名测试推送）
  - `GET /api/agents/[id]/personal/push-channels/[channelId]/deliveries?event=...&limit=20`（按事件过滤，最多 50 条，返回 `retryable` 标记）
  - `POST /api/agents/[id]/personal/push-channels/[channelId]/deliveries`（`{ deliveryId }` 手动重发；已成功、已暂停或内容过期返回 409，不存在返回 404）
- 历史记录保存载荷快照，手动重发优先使用 `pending` 快照，否则使用历史快照；成功后会清理同一 `event:dedupeKey` 的待重试项并补入 `sentKeys`。
- 工作台新增“主动推送”卡片：添加通道、选择订阅事件、暂停/启用、删除与测试推送，展示上次推送时间、最近错误、待重试数量与最近 3 条投递记录；“投递历史”可展开并按事件类型过滤，失败项支持一键“重发”。

### 27. 收件箱高优推送与分诊结果通知

- `inbox_priority` 事件由调度器每 5 分钟扫描活跃 Personal Agent 触发：读取最近 12 小时内状态为 `unread`、优先级为 `high`/`urgent` 的收件箱事件，按用户订阅检查通道后合并成一条推送；单个智能体失败不影响其他智能体。
- 筛选与排序由 MoonBit 组件 `moonbit/constraint/personal.mbt` 的 `selectPersonalInboxPushAlerts()` 统一决策：优先级基数（urgent 1000 / high 700）叠加升级加成、1 小时内到期加成与来源加成（同档加成上限 250，保证 urgent 始终排在 high 前）；重复事件与已建议归档/合并的事件不推送。
- 已通知状态保存在用户偏好键 `personal.inboxPush`（每个用户最多保留 120 条 `{ priority, at }`），同一事件同级别不会重复通知，只有优先级升级（如 `high → urgent`）才会再次通知；免打扰或没有可用通道导致实际未投递时不会记为已通知，留待下个扫描周期重试。
- 推送载荷为 `{ kind: "inbox_priority", count, items: [{ id, title, priority, source, reason, score }] }`，单次最多 5 条；`reason` 取值 `urgent` / `escalated` / `due_soon` / `high_priority`，去重键由本次选中的 `id:priority` 集合哈希生成。
- `triage_result` 事件在单条分诊与批量分诊建议生成后触发：由 MoonBit 组件 `selectPersonalTriagePushResults()` 仅挑选优先级为 `high`/`urgent`、动作类型为 `reply`/`task`/`schedule` 且非重复项的建议，归档/合并类或低优先级建议不会打扰用户。
- 推送载荷为 `{ kind: "triage_result", count, items: [{ itemId, title, priority, actionType, reason, score }] }`，单次最多 3 条；`reason` 取值 `reply_suggested` / `task_suggested` / `schedule_suggested`，去重键由 `itemId:actionType:priority` 集合哈希生成，重复分诊得到相同结论时不会重复推送。
- 工作台“主动推送”卡片与投递历史过滤新增“高优收件”“分诊结果”“巡检摘要”“订阅提醒”事件；新建通道默认订阅全部八类事件。

### 28. 每日主动巡检与待确认分诊摘要

- `POST /api/agents/[id]/personal/inbox/patrol`（写权限，可传 `{ maxTriage?: 1–5 }`）立即对当前智能体执行一次收件巡检；`GET` 返回最近一次巡检摘要（读权限）。
- 巡检只读取状态为 `unread`/`reading`、优先级为 `high`/`urgent` 的收件箱事件（最多 30 条），默认不会处理低优先级事件，也不会自动归档、转任务、合并或发送回复；只有用户显式开启自动应用策略后才会执行低风险动作。
- 是否需要分诊由 MoonBit 组件 `moonbit/constraint/personal.mbt` 的 `selectPersonalPatrolTriageIds()` 决策：未分诊事件与分诊后内容已更新（`generatedAt` 早于 `updatedAt` 超过 10 秒）的事件进入候选，按优先级基数、24 小时内到期加成（+140）与未分诊加成（+80，过期重分诊 +20）排序，单轮默认最多分诊 3 条（上限 5 条，控制模型成本）；其余候选计入 `remainingUntriaged` 留待下一轮。
- 待确认摘要由 MoonBit 组件 `selectPersonalPatrolPending()` 筛选：仅收录 `reply`/`task`/`schedule`/`merge`（疑似重复按 `merge`）建议，`archive` 类自动处理类建议不进入摘要；按优先级基数叠加动作加成（reply 120 / task 90 / schedule 70 / merge 60）排序，单次最多 5 条。
- 同时维护独立的 `applyCandidates` 列表，收录所有 `archive`/`task` 建议（含未进入待确认摘要的归档项），供“确认应用”和自动应用策略使用；它不会进入推送内容。
- 巡检摘要包含 `{ agentId, dateKey, ranAt, scanned, triaged, failed, remainingUntriaged, pendingConfirm, counts, pushed }`，保存在用户偏好键 `personal.inboxPatrol`（每用户最多保留 20 个智能体的最近摘要）；单个事件分诊失败只计入 `failed`，不影响其他事件与摘要落库。
- 有待确认建议时向订阅了 `inbox_patrol` 的通道推送一条合并摘要：`{ kind: "inbox_patrol", dateKey, count, scanned, triaged, items: [{ itemId, title, priority, actionType, reason }] }`，去重键为 `${agentId}:${dateKey}`，同一天重复巡检不会重复推送；免打扰时段由推送通道统一跳过。
- 调度器每小时检查一次（本地时间 08:00 之后才执行），每个智能体每天只自动巡检一次；单个智能体失败不影响其他智能体。
- 工作台“统一收件箱”卡片新增“每日主动巡检”区域：展示最近巡检时间、扫描/新分诊/失败/待下轮数量与待确认建议列表（含动作类型、优先级与“含回复草稿”标记），并提供“立即巡检”按钮；主动推送卡片与投递历史新增“巡检摘要”事件。

### 29. 巡检自动应用策略与 RSI 回流

- `personal.inboxPatrol` 状态现在同时保存最近摘要、每个智能体最近 10 次巡检历史，以及每智能体独立的自动应用策略与最近 20 条策略修订历史；策略结构为 `{ version, enabled, minPriority, autoArchive, autoTask, archiveMinPriority, taskMinPriority, sourceMinPriority, maxPerRun }`，默认关闭，仅允许归档与转任务，单次最多 10 条。
- `GET/PUT /api/agents/[id]/personal/inbox/patrol/policy` 读取、保存或回滚策略；读取需要智能体读权限，写入需要智能体写权限，所有策略按 `agentId` 隔离。每次保存都会生成递增版本并捕获旧策略；`PUT { rollbackFromVersion }` 会找到历史快照后生成新的回滚版本。
- 自动应用候选由 MoonBit 组件 `selectPersonalPatrolAutoApply()` 决策：过滤疑似重复、回复、排期、合并与低于优先级门槛的建议，按优先级与动作加成排序，并遵守 `maxPerRun`；不会自动发送回复、合并事件或静音。
- 每日巡检和手动“确认应用”共用同一应用管线；成功处理后从摘要及历史中裁剪已处理条目，并写入 `autoApplied` 计数供工作台和巡检历史展示。
- 每次实际应用都会通过 `recordPersonalOutcome()` 回流一条 `inbox_patrol_applied` 候选（`category=personal_patrol_apply`），记录模式（自动/手动）、归档/转任务数量与处理条目 ID，不保存正文；同一巡检批次按 `agentId + ranAt + 模式` 幂等。
- 巡检推送只包含自动应用后仍需人工确认的条目；若全部已按策略处理，则不再发送待确认摘要推送。
- 巡检摘要保留最近 30 条应用轨迹（`appliedItems`），记录条目、动作、模式、时间与失败原因，并同步进入 RSI 候选的 `auditItems`；工作台展示最近 3 条，便于回溯重复、失败与幂等状态。
- 个人数据飞轮新增“巡检自动应用”指标与采用率 Badge，并在洞察列表中提示待处理建议数量；所有统计按 `agentId` 与时间窗口过滤。
- 洞察返回按动作与来源拆分的采用画像：归档/转任务分别统计已自动应用、待处理与采用率；来源最多返回 6 项，并逐项给出应用数、待处理数与采用率，旧摘要缺少归因时计入 `unknown`。
- `recommendPersonalPatrolPolicy()` 由 MoonBit 统一输出完整策略建议：
  - 全局规则保持兼容：策略关闭返回 `policy_disabled`；样本少于 3 条返回 `insufficient_data`；待处理建议达到 3 条且约为已应用 2 倍以上时返回 `coverage_gap`，建议下调一档优先级；其余为 `balanced`。
  - 逐动作门槛分别对 `archive` / `task` 的已应用与待处理样本独立判定；逐来源门槛对最近窗口内采用画像前 6 的来源独立判定，并返回 `currentMinPriority`、建议阈值、原因与置信度。
  - `sourceMinPriority` 返回可直接采用的完整来源门槛映射：保留已有显式来源门槛，加入本次建议变化的来源，不为样本平衡且未配置的来源写入冗余门槛，避免无谓锁死后续全局调整。
  - 自动应用实际要求“动作门槛”与“来源门槛”同时满足（取更严格者）；来源未配置时回退到对应动作门槛。
- 策略结构扩展为 `{ enabled, minPriority, autoArchive, autoTask, archiveMinPriority, taskMinPriority, sourceMinPriority, maxPerRun }`；旧策略缺少细粒度字段时，动作门槛回退到全局 `minPriority`，来源门槛为空。
- 当任一全局/动作/来源门槛或动作开关与当前策略不同，且对应建议的最高置信度不低于 45% 时，下一步行动中心也会生成 `patrol_policy` 行动；执行时会一次性写回完整策略并保留单次上限。
- 工作台策略编辑器支持分别调整全局、归档、转任务门槛；数据建议区展示全局与动作建议、最高置信度及前 4 个来源建议，“采用完整策略”会一并写入动作与来源门槛。
- 每次保存策略都会记录 `{ version, actor, previous, policy }` 修订记录；手动保存、行动中心采纳、推荐应用与回滚分别标记来源，回滚记录 `rollbackFromVersion`。历史按智能体最多保留 20 条，工作台展示最近 3 条并提供一键回滚。
- 自动应用摘要与巡检摘要记录当时的 `policyVersion`，实际应用回流 RSI 候选时携带同一版本，便于后续按策略版本评估效果并定位回滚点。
- 个人洞察按 `policyVersion` 聚合最近巡检历史，输出每版本的运行次数、自动应用、人工纠正、待处理、失败与自动覆盖率；旧摘要缺少版本时归入 `v1`。
- MoonBit 组件 `evaluatePersonalPatrolPolicyVersions()` 对当前版本与最近一个样本充足的基线版本做质量加权对比：质量分以自动覆盖率为基础，按尝试样本计算失败率（每 1% 扣 2 分）与人工纠正率（每 1% 扣 1 分），限制在 `0..100`；当前样本少于 3 条或没有可用基线时返回 `insufficient_data`，质量分下降至少 15 分或自动覆盖率下降至少 20 个百分点时返回 `regressed` 并给出 `rollbackVersion`，覆盖率提升至少 15 个百分点时返回 `improving`，其余为 `stable`。
- 回归结果会进入洞察提示和行动中心：若目标版本仍在修订历史中，生成高优先级 `patrol_policy_rollback` 行动；执行后通过回滚接口生成新的策略版本，保留旧版本用于后续审计。缺少历史快照时只提示效果，不提供无法执行的自动回滚。
- 工作台“策略版本效果”面板展示状态、置信度、当前/基线覆盖率、质量分与最近 4 个版本的指标，并在回归时提供直接回滚按钮。
- 个人数据飞轮新增“巡检自动应用”指标与采用率 Badge，并在洞察列表中提示待处理建议数量；所有统计按 `agentId` 与时间窗口过滤。

### 30. 巡检策略在线 A/B 实验

- `personal.inboxPatrol` 状态新增按智能体隔离的 `experiments`，最多保留 10 条；每个实验保存控制策略快照、候选策略快照、控制版本、候选指纹、开始时间和决策记录。同一智能体同时只允许一个 `running` 实验。
- 每个实验持久化 `maxDurationDays`（默认 21 天，允许 1–60 天，旧数据缺省回填 21 天）。调度器每小时巡检后自动检查到期实验：仅当 MoonBit 评估给出非显著结论（`max_duration_reached`）时自动安全停止并继续使用控制策略，不修改任何策略参数；强采纳/强回归结论仍留给行动中心由用户确认。
- 实验候选来自完整策略建议，但不会直接改写控制策略；仅当策略已启用且候选阈值确实变化时才能启动。保存或回滚控制策略会自动把运行中的实验标记为 `discarded`（`policy_changed`），避免控制组漂移。
- 实验采用确定性 FNV-1a 哈希对 `${experimentId}:${dateKey}` 分流，同一实验同一天的巡检稳定进入 `control` 或 `candidate`，重复运行与重放可复现；实验 ID 与分流臂写入巡检摘要 `policyExperiment`，候选臂使用候选策略阈值执行自动应用，但摘要仍记录控制版本并携带实验标识。
- 个人洞察按实验 ID 与臂聚合运行次数、扫描/分诊、自动应用、人工纠正、待处理与失败；候选臂运行不进入策略版本效果对比，防止实验流量污染 control 版本指标。
- MoonBit 组件 `evaluatePersonalPatrolExperiment()` 统一输出实验评估：输入包含 `elapsedDays` 与 `maxDurationDays`，输出 `remainingDays` 与 `expired`；两组各至少 4 条尝试样本后才比较质量分与覆盖率，置信度按较小样本数增长并限制在 `45..95`；候选质量分提升至少 8 分且覆盖率最多下降 5 个百分点，或覆盖率提升至少 15 分且质量分不下降时返回 `improving/adopt`；质量分下降至少 10 分，或覆盖率下降至少 20 分且质量分同时下降时返回 `regressed/discard`；其余返回 `stable/keep_running`；当达到最长运行期限且未形成强采纳/强回归结论时返回 `discard/max_duration_reached`，强结论优先于到期。
- 接口 `GET/POST /api/agents/[id]/personal/inbox/patrol/experiment` 读取实验状态并执行 `start` / `adopt` / `discard`。`start` 可由服务端根据当前完整推荐策略生成候选，并可通过 `maxDurationDays` 指定最长运行天数（默认 21 天，范围 1–60 天）；`adopt` 仅在 MoonBit 评估建议采纳时允许，写入候选策略并生成新版本，修订来源为 `experiment`；`discard` 停止实验并继续使用控制策略。所有写操作遵循智能体写权限。
- 行动中心新增 `patrol_experiment_start`（策略已启用且推荐置信度不低于 55%）、`patrol_experiment_adopt`（评估建议采纳）与 `patrol_experiment_discard`（评估建议停止或到期停止）；运行中实验会抑制直接策略采纳和版本回滚建议，避免多个策略变更竞争，到期行动会明确提示保留当前控制策略。
- 采纳与停止决策都会以 `patrol_experiment_decided` 回流 RSI 评估候选，携带实验 ID、候选指纹、控制/采纳版本、最长运行期限、置信度与两组质量分/覆盖率差值；巡检建议实际应用（`inbox_patrol_applied`）也会携带 `policyExperiment`（实验 ID、分流臂、控制版本），用于按实验臂长期归因；同一实验同一决策按 `agentId + experimentId + decision` 幂等，失败不阻塞策略落库。
- 工作台策略面板新增“巡检策略 A/B 实验”卡片：展示已运行/最长/剩余天数、是否到期、控制/候选两组覆盖率、质量分、人工纠正、失败、置信度、候选阈值与最近一次巡检分流臂，并提供“启动 A/B 实验”“采纳候选”“停止实验”操作；个人洞察会同步生成实验状态与到期提示。

### 31. 偏好因果记忆与来源置信度计划

- 新增确定性偏好记忆构建器 `buildPersonalPreferenceMemory()`：只读当前智能体最近 30 天的每日计划反馈、周复盘反馈、巡检自动应用/待确认记录、已接受时间块与静音步骤、明确纠正记录（`ExecutionTrace.feedback='corrected'`）以及置顶记忆块；不新增数据表，也不改写用户明文偏好。
- 信号覆盖计划密度、专注时长、时间块接受度、复盘节奏、巡检自主度与明确纠正主题（简洁/详细/先确认/更主动），每条信号包含 `status`、`confidence`、`sampleSize`、`supportRate`、`evidence`（来源与摘要）以及可选 `suggestion`。
- 证据评分由 MoonBit 组件 `scorePersonalPreferenceEvidence()` 统一执行：支持/反对比率、绝对一致度、样本量基础分（≥6 条为 90，否则 `25 + 12 × 样本数`）、显式记忆 +8 加分，最终置信度限制在 `0..95`；总样本 <2 返回 `insufficient`，支持率 ≥70% 为 `positive`、≤30% 为 `negative`，其余为 `mixed`。
- 计划密度与专注时长优先比较不同配置桶的完成率：选中完成率最高且样本 ≥2 的桶，并把其他桶的完成/跳过并入支持与反对证据，因此“标准比精简更容易完成”这类对比可被直接量化；置顶记忆块中与配置匹配的明文偏好会作为额外 `memory` 证据并提升置信度。
- 证据混合或显式偏好与近期行为冲突时生成 `clarifications`（最多 3 条），供对话与每日计划主动向用户澄清；不会因为证据混合而自动改写偏好。
- 个人洞察接口新增 `preferenceMemory`（`generatedAt/windowDays/signals/clarifications/summary`），按置信度、样本量与 ID 排序取前 8 条；所有辅助查询失败都会降级为空信号，不影响主面板。
- 每日计划投递会读取偏好记忆，把计划相关信号（密度/专注时长/时间块接受度）的前 3 条写入 `metadata.preferenceSignals` 与正文，并给出 `planConfidence`（信号平均置信度，无信号为 null）与 `clarification`（仅限计划相关信号的澄清）；今日计划 GET 接口安全回读这些字段，旧数据回退为空。
- 个性化计划在正文和元数据中显式区分“行为自适应”（短期连续完成/跳过）与“偏好证据信号”（跨周期对比与置信度）；工作台今日计划卡片展示来源置信度、信号摘要与待澄清问题，并新增“偏好因果记忆”卡片展示信号状态、样本量、支持率、证据来源与澄清列表。
- 对话上下文 `buildPersonalContext()` 末尾追加“偏好因果记忆”与“待澄清”两节，仅引用前 3 条信号与前 2 条澄清，并强调记忆由行为与反馈推导、不是用户明文设定。
- 下一步行动中心新增 `daily_plan_preference`：仅当计划相关信号为 `positive`、置信度 ≥60%、建议与当前配置不同，且当日未出现周风险降密度行动时生成；执行时合并写回密度/专注时长，并把调整前后值、信号 ID 与计划置信度以 `preference_plan_applied`（`category=personal_preference_memory`）回流 RSI 候选，按当天与前后配置幂等。

### 32. 偏好计划离线回放与影子执行门控

- 每日计划投递时，若偏好记忆中对密度或专注时长存在 `positive` 建议，会在 `metadata.preferenceShadow` 记录影子策略配置 `{ policyDensity, policyFocusMinutes, diverged, signalIds }`，与真正投递的配置对比但不改变投递结果；反馈后的计划会进入回放与影子统计。
- 新增 `buildPersonalPreferenceReplay()` 与个人洞察字段 `preferenceReplay`，对当前偏好候选做走步式（walk-forward）离线回放：
  - 按 `dateKey` 升序逐日推进，每天只使用严格早于当天的完成/跳过样本决定候选配置是否已被支持（候选桶至少 2 条样本且未被其他桶按完成率、样本量严格压过）；
  - 策略与实际配置一致的日子直接使用真实结果（matched），不一致的日子用当日之前候选桶的经验完成率做直接法插补（mismatch），避免前视泄漏；
  - 覆盖率 = 可用回放日 / 维度内判定日总数，同时统计影子执行次数与一致率。
- MoonBit 组件 `evaluatePersonalPreferenceReplay()` 对逐日策略分与实际分做配对差分评估：计算估计完成率、实际完成率、提升值、样本方差、95% 置信区间与置信度，输出 `promising / not_beneficial / inconclusive / insufficient` 及 `suggest / clarify / hold` 建议；判定日少于 8 天或一致/不一致任一侧少于 2 天时返回 `insufficient`。
- 自主度门控：行动中心生成 `daily_plan_preference` 时，若对应维度回放建议为 `hold`（显著负向），抑制该维度的自动调整行动；`promising` 与 `inconclusive` 仍可生成，但行动详情会附带离线回放结论，执行时把回放摘要一并写入 `preference_plan_applied` RSI 候选用于长期归因。
- 个人洞察与工作台“偏好因果记忆”卡片新增离线回放区：展示每个维度的回放判定日、一致/不一致天数、估计 vs 实际完成率、95% 区间、结论与置信度，以及影子执行次数与一致率；会话上下文在存在 `clarify/hold` 结论时追加“偏好回放门控”一节。
- 所有回放查询失败或样本不足都会降级为空的回放报告，不影响每日计划投递、洞察与行动中心主流程。

### 33. 巡检策略多候选序列化实验与上下文 bandit

- 实验模型在保持单候选 A/B 完全向后兼容的基础上，新增可选 `candidates`（2–4 个候选，每项含 `id`、策略快照与指纹）和 `adoptedCandidateId`；旧的 `candidatePolicy`/`candidateFingerprint` 始终镜像首个候选，旧实验与单候选路径的摘要形状不变。
- `buildInboxPatrolExperimentCandidatePatches()` 从完整推荐 patch 生成并去重三类候选：完整推荐、仅阈值/来源优先（沿用当前自动动作开关）、全局简化（沿用推荐自动动作开关并把归档/转任务门槛收敛到全局门槛）；若去重后不足 2 个候选，API 自动回退到单候选实验，避免为变体而变体。
- 新增 MoonBit 组件 `selectPersonalPatrolExperimentCandidate()`：输入实验时间状态、控制组指标、各候选指标（`runs/autoApplied/manualApplied/waiting/failed`）、当前候选与每个候选最小运行次数，输出 `continue / switch / promote / stop`、原因码、下一候选、推荐候选、是否提前收敛、逐候选质量分/覆盖率/差值/bandit 分值及探索进度。
- 选择规则：控制组尝试样本不足 4 条时优先补样本；存在未满足最小运行次数或少于 4 条尝试样本的候选时，优先探索运行次数最少者；任一候选运行至少 2 次且满足“质量分 ≥60、质量分较控制组提升 ≥18 且覆盖率最多下降 5 点”或“覆盖率提升 ≥25 点、质量分不下降且覆盖率 ≥70%”时提前收敛并推荐该候选；当前候选质量分下降 ≥15 分（或覆盖率下降 ≥25 点且质量分下降）时切换到其他候选；全部候选充分探索后沿用质量分提升 ≥8 且覆盖率最多下降 5 点，或覆盖率提升 ≥15 且质量分不下降的采纳门槛；全部候选均回归则停止；未形成结论时按 `qualityDelta × 100 + adoptionDelta × 25 + 4000 / (runs + sample + 2)` 的上下文 bandit 分值在已探索候选中继续利用并保留探索Bonus；到期但无强结论时停止，强采纳/强回归结论优先于到期。
- 巡检运行保持无状态、可重放的确定性分配：每次巡检基于最近最多 10 条历史摘要聚合控制组与候选组，再调用 MoonBit 选择器决定下一候选，不持久化易竞态的“当前臂”游标；控制/候选仍由 `${experimentId}:${dateKey}` 哈希确定，候选日使用 `selectedCandidateId` 对应策略并把 `candidateId` 写入摘要 `policyExperiment`。当选择器给出 `promote` 或 `stop` 时，该实验暂停分流并继续使用控制策略，等待行动中心确认，避免结论后继续消耗实验流量。
- 个人洞察对系列实验聚合每个候选的运行、自动/手动应用、待处理、失败、质量分、相对控制组差值与 bandit 分值，并映射为现有 `adopt/discard/keep_running` 决策；评估附带 `series` 明细（动作、下一步/推荐/当前候选、提前收敛、已探索数量与各候选指标），巡检建议实际应用（`inbox_patrol_applied`）携带候选 ID 便于长期归因。
- `adopt` 支持候选级采纳：系列实验只能采纳 MoonBit 评估推荐的候选，写入该候选策略并生成新版本，实验记录 `adoptedCandidateId`；`patrol_experiment_decided` 的 RSI outcome 额外携带候选数量、采纳候选 ID/指纹、系列动作、是否提前收敛以及每个候选的质量/覆盖率和 bandit 快照，形成从探索、收敛、采纳到长期效果归因的数据飞轮。
- 接口 `POST /api/agents/[id]/personal/inbox/patrol/experiment` 的 `start` 支持 `mode: "series"`（服务端按当前策略与推荐 patch 生成候选）及显式 `candidatePatches`（2–4 个）；旧请求不传模式时保持单候选行为。工作台卡片与行动中心展示多候选列表、当前/下一步/推荐候选、探索进度、bandit 分值、提前收敛标记和候选级阈值，并提供多候选启动、推荐候选采纳与停止操作。
- MoonBit 组件 `calibratePersonalPatrolBanditHistory()` 将已结案实验的候选指纹、采纳/停止状态与采纳版本长期结果（自动应用、待处理、失败）转化为策略指纹先验；`selectPersonalPatrolExperimentCandidateWithHistory()` 用该先验按权重混合候选质量分，对“曾经高质量采纳”的指纹降低探索 bonus、对“曾经停止”的候选进一步减少 bonus，并在置信度上限 95 内提升决策置信度。校准摘要（指纹数、采纳/停止数、证据数、先验质量、先验权重、状态与原因码）随洞察 `series.calibration`、行动中心候选采纳详情和巡检运行选择链路输出，使候选级长期结果反向校准下一轮探索。
- 跨策略族先验扩展：`buildInboxPatrolBanditHistory()` 会按控制策略把候选归类为 `full / threshold_only / global_only`，`buildInboxPatrolCandidateContexts()` 把当前候选的指纹与策略族传给 MoonBit。`selectPersonalPatrolExperimentCandidateWithContexts()` 按“相同指纹 → 相同策略族聚合 → 相同候选 ID”的顺序解析先验；指纹先验权重最高，策略族先验聚合采纳/停止样本、按样本加权质量分，并把 `historySource/historyStatus` 随逐候选评估输出。
- 提前收敛阈值会根据全局校准与候选先验自适应：正向先验放宽到质量提升 14 或覆盖率提升 20 点，负向先验收紧到质量提升 24 或覆盖率提升 32 点且要求更多样本/运行；无先验时保持 18/25 点的原始阈值。没有 contexts 或策略族时，原有 `WithHistory`、预算选择与单候选行为完全不变。
- 工作台候选徽标显示先验来源（指纹/策略族）与状态，长期闭环变为：历史结案 → 策略指纹/族先验 → 当前探索收敛 → 采纳/停止 → 长期结果再入库校准。

### 34. 目标推进离线回放与自主度门控

- 新增 `buildPersonalGoalReplay()` 与个人洞察字段 `goalReplay`，对当前 `active/waiting_user` 目标做走步式（walk-forward）离线回放：只读取当前智能体最近 90 天内已有 `startedAt` 的完成/失败步骤，按执行时间升序推进，每个历史步骤只使用严格更早的执行结果判定。
- 回放把“继续自动推进”作为候选策略、“按证据门控先按住”作为基线：早期样本不足 2 条时不参与判定；先验成功率 ≥50% 的判定日视为门控与自动推进一致（matched），直接使用实际结果；先验成功率 <50% 的判定日视为门控应拦截（mismatch），用该目标更早的经验成功率做直接法插补，避免前视泄漏。
- 复用 MoonBit `evaluatePersonalPreferenceReplay()` 计算配对差分的 95% 区间、置信度与 `promising / not_beneficial / inconclusive / insufficient` 结论；当自动推进在门控应拦截的样本上持续跑输时，给出 `hold`，表示该目标的自动推进策略未显示收益。
- 新增 MoonBit 组件 `selectPersonalGoalAdvanceGate()`：结合回放结论/置信度、最近连续失败次数、判定样本数、失败数与整体成功率，输出 `allow / confirm / block`、原因码与置信度；连续失败 ≥3 次直接 `block`，`not_beneficial` 且置信度 ≥60% 也 `block`，低置信度负向或证据不确定返回 `confirm`，证据不足但已有连续失败返回 `confirm`。
- 行动中心生成 `goal_advance` 前先查该目标的回放门控：`block` 时抑制自动推进建议（目标卡片仍保留手动“推进”入口），其他情况正常生成并在详情中附带离线回放结论；被门控的目标不会中断重试、调整计划、暂停等既有行动。后台目标巡检 `reviewPersonalGoals()` 也会按智能体构建一次回放，对 `block` 的目标跳过自动执行、顺延下一次巡检并写入“离线回放门控暂缓自动推进”摘要，避免自主模式绕过门控；手动“推进”接口不受影响，仍作为用户显式覆盖。
- 个人洞察报告 `goalReplay`（`generatedAt/windowDays/totalGoals/replays/summary`）与工作台“目标推进离线回放”卡片展示每个目标的判定次数、覆盖率、实际成功率、一致/不一致样本、95% 区间、门控结论与置信度；目标列表对被暂缓自动推进的目标显示“自动推进暂缓”标记，洞察摘要同步提示。
- 所有回放查询失败或样本不足都会降级为空报告，不影响目标推进、洞察与行动中心主流程；旧的单步骤重试/重规划路径完全不变。

### 35. 回放结果驱动的探索预算与长期效果归因

- 新增 MoonBit 组件 `derivePersonalExplorationBudget()`：汇总偏好回放 `hold` / `promising` / `clarify` 与目标回放暂缓（`suppressed`）/ `promising` / `confirm` 计数，输出 50%–150% 的探索预算、状态（`cautious / neutral / exploratory`）、原因码与信号计数。规则顺序：负向信号 ≥2 或偏好 `hold` 与目标暂缓同时出现 → 60%（`replay_negative_strong`）；仅 1 个负向且无正向 → 75%（`replay_negative`）；正负并存 → 95%（`replay_mixed`）；正向 ≥2 → 130%（`replay_positive_strong`）；正向 1 个 → 115%（`replay_positive`）；仅有 `clarify/confirm` → 100%（`replay_uncertain`）；无回放证据 → 100%（`replay_insufficient`）。
- MoonBit 选择器新增 `selectPersonalPatrolExperimentCandidateWithBudget()`：在既有上下文 bandit 公式上按 `explorationBudgetPercent / 100` 缩放 `explorationBonus`（adopted 800/…、rejected 1200/…、未知 4000/…），并在结果中返回 `explorationBudgetPercent`（钳制 50–150）；原有 `selectPersonalPatrolExperimentCandidate()` 与 `WithHistory()` 固定使用 100%，既有行为完全不变。
- 新增 TS 模块 `derivePersonalExplorationBudget()` / `resolvePersonalExplorationBudget()`：个人洞察直接复用已构建的偏好回放与目标回放；巡检运行时按智能体以动态导入解析两份回放，任何查询或构建失败都降级为 100% 中性预算，不影响既有巡检主流程。
- 探索预算接入两个选择入口：个人洞察的系列实验展示/采纳建议与每日巡检的真实候选选择都携带同一个 `explorationBudgetPercent`；系列明细 `series.explorationBudget` 与洞察根字段 `explorationBudget` 同步输出 `{ percent, status, reasonCode, statement, signals }`，工作台实验卡片展示“探索预算 x% · 状态 · 原因码”，洞察摘要生成“巡检实验收紧/扩大探索…”提示。
- 长期效果归因：巡检实验启动时把当时的探索预算快照写入实验记录（`explorationBudget`），巡检摘要 `digest.explorationBudget` 随历史持久化并在读取时校验；巡检应用回流 `inbox_patrol_applied` 与实验决策回流 `patrol_experiment_decided` 的 RSI outcome 都附带当时的 `explorationBudget`，配合既有候选/实验字段可回看“某一轮探索预算下采纳的候选，长期应用效果如何”；实验决策与候选采纳行动详情附带回放探索预算，便于人工审阅。

### 36. 提醒频率离线回放与降频门控

- 新增 `buildPersonalReminderReplay()` 与个人洞察字段 `reminderReplay`，对周复盘投递频率做走步式（walk-forward）离线回放：读取最近 180 天内 `weekly-review:` 收件箱条目与 `personalReviewFeedback` 反馈，按周升序推进，每周只用严格更早的反馈（最近 5 条）模拟 `resolveReviewDeliveryPolicy()` 是否要求降频隔周投递。
- 回放把“按反馈降频（隔周）”作为候选策略、“每周投递”作为基线：候选会跳过投递的周记为不一致样本（mismatch），候选得分取中性 50（既不贡献帮助也不造成打扰），每周投递按真实反馈得分（有帮助 100 / 无帮助 0）；候选会投递的周记为一致样本（matched），两侧都取真实得分；复用 MoonBit `evaluatePersonalPreferenceReplay()` 计算配对差分的 95% 区间、置信度与 `promising / not_beneficial / inconclusive / insufficient`。
- 新增 MoonBit 组件 `selectPersonalReminderCadenceGate()`：输入回放结论/置信度/判定周数/一致与不一致周数、反馈启发式请求的 `requestedCadenceWeeks` 与“太频繁/别每周/降低频率”等显式备注标记，输出 `cadenceWeeks`、`gate`（`allow / confirm / block`）、原因码、置信度与是否降频。规则顺序：未请求降频 → 保持每周（`keep_weekly`）；显式降频备注 → 尊重用户意图允许降频（`explicit_low_frequency_request`）；回放 `not_beneficial` 且置信度 ≥60 → `block` 并保持每周（`replay_hold`）；低置信度负向 → `confirm` 并保持每周（`replay_hold_low_confidence`）；回放 `promising` → `allow` 降频（`replay_support`）；证据不足或不确定 → 沿用反馈启发式（`replay_insufficient / replay_inconclusive`）。
- 周复盘投递（`pushWeeklyReviews`）在跳过隔周之前先过门控：回放 `hold` 时不再自动降频，继续每周投递；周复盘条目 `metadata` 记录 `requestedCadenceWeeks`、`cadenceGate`（门控结论/原因/置信度）与 `reminderReplay`（回放结论/提升值/判定周数），形成从反馈、回放到投递频率调整的长期归因；回放构建或门控异常时降级为反馈启发式，不阻塞周复盘投递。
- 个人洞察与工作台新增“提醒频率离线回放”卡片，展示判定周数、覆盖、一致/不一致周数、结论与置信度；洞察摘要对 `not_beneficial` 提示“自动降频已被拦截”，对 `promising` 提示支持降频。

## 下一阶段

1. 将多候选实验扩展到跨任务的序列化调度，在现有策略族先验之上加入任务形态与时段上下文先验。
2. 在已有“在线暂存升级 + 启动校验 + 重启切换”（见 `docs/ONLINE_UPDATE.md`）基础上，演进为双进程蓝绿/滚动切换，在不中断活跃会话的前提下完成版本替换与自动回退。
