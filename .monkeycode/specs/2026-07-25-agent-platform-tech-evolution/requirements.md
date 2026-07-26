# 需求文档：T-agent 技术演进优化方向（2026H2）

## 引言

本文档基于 2025-2026 年全球 AI Agent 领域最新技术趋势，结合 T-agent 当前架构现状，制定下半年技术演进优化方向。目标是将 T-agent 从"功能完整的智能体管理平台"升级为"基于开放协议栈的生产级 Agent 操作系统"。

### 现状评估

T-agent 当前已具备：MCP 工具协议（19 预置模板）、多 Agent 工作流引擎、5 层记忆系统、知识库 RAG、SkillOS 技能进化、约束引擎 HITL、基础可观测性。核心短板集中在：MCP 使用停留在静态模板、代码执行缺乏隔离沙箱、RAG 仅关键词匹配、观测未标准化、缺乏跨系统互操作协议。

### 技术趋势对齐矩阵

| 趋势 | 当前状态 | 目标阶段 | 优先级 |
|------|---------|---------|--------|
| MCP 协议 | 静态模板注册 | 流式传输 + MCP Apps + 市场发现 | P0 |
| 代码执行沙箱 | CLI runtime 直连 | Docker/E2B 隔离执行 | P0 |
| Agentic RAG | 关键词 contains 匹配 | 自主规划 + 多跳检索 + 反思 | P1 |
| 可观测性 (OTel) | 自定义 trace 表 | OpenTelemetry + Langfuse | P1 |
| A2A 协议 | 无 | Agent Card + 任务委派 | P1 |
| HITL 增强 | 约束阻断 | 审批流 + 中断续接 | P1 |
| 记忆工程化 | 5 层静态分类 | 主动压缩 + 语义合并 + 程序记忆 | P2 |
| LangGraph 编排 | 自研 WorkflowEngine | 循环/条件/子图/人工节点 | P2 |
| MCP 市场扩展 | 19 模板 | 接入 Registry 一键安装 | P2 |
| GraphRAG | 无 | 实体关系图谱 + 全局摘要 | P3 |
| Agent 对外暴露 | 无 | Agent-as-MCP-Server | P3 |

---

## 术语表

- **MCP**：Model Context Protocol，Anthropic 定义的 AI 与外部工具/数据交互标准协议
- **A2A**：Agent-to-Agent Protocol，Google 定义的 Agent 间任务委派与互操作协议
- **OTel**：OpenTelemetry，云原生可观测性标准，提供 Trace/Metric/Log 统一采集
- **HITL**：Human-in-the-Loop，人机协作模式，Agent 在关键节点暂停等待人类决策
- **Agentic RAG**：智能体驱动的检索增强生成，Agent 自主规划检索策略并自我反思
- **E2B**：开源代码执行沙箱，基于 Firecracker microVM 提供安全隔离环境
- **GraphRAG**：基于知识图谱的 RAG，通过实体关系提取和社区发现提升全局问答能力

---

## 需求列表

### 需求 1：MCP 协议深度集成

**用户故事：** AS 平台开发者, I want T-agent 通过标准 MCP 协议连接任意外部工具, so that 工具集成不再需要定制开发且兼容整个 MCP 生态

#### 验收标准

1. WHEN 用户添加 MCP Server, the system SHALL 支持 Streamable HTTP 传输（替代仅 stdio），确保远程 MCP Server 可连接
2. WHEN MCP Server 返回大型结果, the system SHALL 通过流式传输逐步 yield 内容给对话界面
3. WHEN 用户浏览 MCP 市场, the system SHALL 从 MCP Registry 拉取可安装的 MCP Server 列表并支持一键安装
4. WHEN 自定义工具与 MCP 工具并存, the system SHALL 统一通过工具注册表调度，对 Agent 透明
5. IF MCP Server 连接断开, the system SHALL 自动重试 3 次并在失败后降级为错误提示

### 需求 2：代码执行安全沙箱

**用户故事：** AS 平台用户, I want Agent 生成的代码在安全隔离环境中执行, so that 恶意代码或错误操作不会影响宿主机

#### 验收标准

1. WHEN Agent 调用代码执行工具, the system SHALL 在 Docker 容器或 E2B 沙箱中执行代码
2. WHEN 代码执行超时, the system SHALL 在 30 秒后强制终止并返回超时错误
3. WHEN 代码尝试访问沙箱外文件系统或网络, the system SHALL 拦截并返回权限拒绝
4. WHEN 用户需要持久化执行结果, the system SHALL 将沙箱内产物通过安全通道同步到工作空间
5. IF Docker 不可用, the system SHALL 回退到受限制的本地进程执行并明确标注风险等级

### 需求 3：Agentic RAG 检索升级

**用户故事：** AS 知识库使用者, I want Agent 自主判断检索策略并进行多轮检索, so that 复杂问题能跨文档、多来源地找到准确答案

#### 验收标准

1. WHEN Agent 收到用户问题, the system SHALL 分析问题复杂度并自主选择检索策略（关键词/语义/结构化查询）
2. WHEN 首次检索结果不满足置信度阈值, the system SHALL 自动改写查询并执行第二轮检索
3. WHEN 问题需要多来源交叉验证, the system SHALL 并行查询知识库、外部搜索、数据库并合并去重
4. WHEN 检索完成, the system SHALL 对来源进行可信度评分并标注引用来源
5. IF 所有检索策略均未找到相关内容, the system SHALL 诚实告知用户并建议优化问题表述

### 需求 4：全链路可观测性

**用户故事：** AS 平台运维者, I want 通过标准化 Trace 追踪每次 Agent 调用的完整链路, so that 能快速定位失败原因并分析成本

#### 验收标准

1. WHEN Agent 执行对话, the system SHALL 以 OpenTelemetry Span 格式记录 LLM 调用、工具调用、检索操作、记忆读写
2. WHEN 用户查看 Trace 详情, the system SHALL 展示每个 Span 的耗时、Token 消耗、输入输出摘要
3. WHEN 单次对话 Token 消耗超过阈值（默认 100K）, the system SHALL 发出成本告警
4. WHEN 工具调用失败, the system SHALL 在 Trace 中标记 error Span 并关联错误堆栈
5. IF 外部 Langfuse 实例已配置, the system SHALL 通过 OTLP 协议导出 Trace 数据

### 需求 5：A2A 协议集成

**用户故事：** AS 平台架构师, I want T-agent 能发现并委派任务给其他 Agent 系统, so that 跨平台、跨厂商的 Agent 协作成为可能

#### 验收标准

1. WHEN T-agent 启动, the system SHALL 暴露 Agent Card（JSON 元数据名片）描述自身能力和接口
2. WHEN 用户配置外部 Agent Card URL, the system SHALL 发现该 Agent 的能力并注册为可用协作节点
3. WHEN 任务需要委派给外部 Agent, the system SHALL 通过 A2A 协议发送任务并轮询结果
4. WHEN 外部 Agent 任务完成, the system SHALL 接收工件（Artifact）并整合到当前对话上下文
5. IF 外部 Agent 任务超时（默认 300 秒）, the system SHALL 取消任务并通知用户

### 需求 6：HITL 审批流增强

**用户故事：** AS 开发者, I want Agent 在执行高风险操作前征求我的确认, so that 我不会意外丢失代码或数据

#### 验收标准

1. WHEN Agent 计划执行高风险操作（git push / 文件删除 / 数据库变更）, the system SHALL 暂停执行并弹出审批卡片
2. WHEN 审批卡片展示, the system SHALL 包含操作描述、影响范围、风险等级和替代方案
3. WHEN 用户批准操作, the system SHALL 从暂停点继续执行并记录审批日志
4. WHEN 用户拒绝操作, the system SHALL 通知 Agent 调整方案或跳过该步骤
5. WHILE 处于等待审批状态, the system SHALL 保持对话会话不丢失，支持用户切换页面后返回继续

### 需求 7：记忆工程化升级

**用户故事：** AS 长期用户, I want Agent 记住我的偏好和项目上下文并在多轮对话中持续优化回答, so that 使用越久体验越好

#### 验收标准

1. WHEN 对话轮数超过 20 轮, the system SHALL 对工作记忆执行主动摘要压缩，保留关键决策和未解决问题
2. WHEN 多条语义相似的短期记忆被检测到, the system SHALL 自动合并为一条长期记忆并更新重要性权重
3. WHEN Agent 成功完成某类任务 3 次以上, the system SHALL 提取程序记忆（操作步骤模板）供后续同类任务复用
4. WHEN 上下文窗口接近上限, the system SHALL 优先保留高重要性记忆并丢弃低权重的冗余信息
5. IF 用户显式要求遗忘某类信息, the system SHALL 在 24 小时内衰减对应记忆并将相关经验标记为已废弃

### 需求 8：LangGraph 工作流引擎

**用户故事：** AS 流程设计师, I want 通过可视化画布编排包含条件分支和循环的复杂工作流, so that 多步骤 Agent 任务可以被精确控制

#### 验收标准

1. WHEN 用户拖拽节点到画布, the system SHALL 支持条件分支节点（if/else）、循环节点（for/while）、人工审批节点
2. WHEN 工作流执行到条件分支, the system SHALL 根据上游输出动态选择路径
3. WHEN 子工作流被触发, the system SHALL 在独立上下文中执行并可接收父工作流传入参数
4. WHEN 工作流节点失败, the system SHALL 根据节点配置执行重试（最多 3 次）或进入错误处理分支
5. WHEN 用户查看工作流执行历史, the system SHALL 以 Gantt 图展示各节点耗时和状态

### 需求 9：Agent 对外暴露为 MCP Server

**用户故事：** AS 系统集成者, I want 将配置好的 T-agent 作为标准 MCP Server 暴露, so that 其他系统（如 IDE、CI/CD）可以直接调用其能力

#### 验收标准

1. WHEN Agent 配置中启用"作为 MCP Server 暴露", the system SHALL 生成 MCP Server 端点和 Agent Card
2. WHEN 外部 MCP Client 连接, the system SHALL 将 Agent 的核心能力（对话/检索/工具调用）映射为 MCP Tool
3. WHEN 外部 Client 调用 MCP Tool, the system SHALL 记录调用来源、参数和结果到审计日志
4. IF Agent 处于繁忙状态, the system SHALL 返回 429 并附带 Retry-After 头

---

## 优先级矩阵

```
影响力
 高 │  P1: Agentic RAG    │  P0: MCP 升级
    │  P1: HITL 增强      │  P0: 代码沙箱
    │  P1: A2A 协议       │  P1: 可观测性
    │                     │
 低 │  P3: GraphRAG       │  P2: 记忆工程化
    │                     │  P2: MCP 市场
    │                     │  P2: LangGraph
    │                     │  P3: Agent-as-Server
    └─────────────────────┴──────────────────────
       低 ←── 实施难度 ──→ 高
```

## 迭代路线图

| 阶段 | 时间 | 交付物 |
|------|------|--------|
| Phase 1 (P0) | 2-3 周 | MCP 流式传输 + Streamable HTTP + Docker 沙箱 |
| Phase 2 (P1) | 3-4 周 | Agentic RAG + OTel 可观测性 + HITL 审批 + A2A 协议 |
| Phase 3 (P2) | 3-4 周 | 分层记忆压缩 + LangGraph 工作流 + MCP 市场连接 |
| Phase 4 (P3) | 2-3 周 | GraphRAG + Agent-as-MCP-Server |
