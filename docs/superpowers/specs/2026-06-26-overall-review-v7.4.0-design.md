# 整体 Review 修复设计 v7.4.0

## 目标
基于《编程之道》（简洁、连贯、不冗余）和《编程之禅》（留白、克制、适时清理）审查 5 个问题。

## G1：版本号统一（7.3.0 → 7.4.0）
- constants.ts APP_VERSION → 7.4.0
- README badge + footer → 7.4.0
- CHANGELOG 新增 v7.4.0 章节
- package.json 3.5.0 → 7.4.0（严重不一致修复）
- ARCHITECTURE.md v7.2.0(计划中) → 更新为已发布回顾

## G2：硬编码清理 + 常量冲突修复
- 5 处 'glm-4.6' 硬编码 → FALLBACK_MODEL（sidebar/agents-view/settings/seed）
- MAX_FILE_SIZE 冲突：security.ts 10MB → 删本地定义改 import constants(5MB)
- CONTEXT_WINDOW 冲突：group-chat messages/route.ts 20 → 删本地定义改 import constants(40)
- dashboard-view 假活动流（Atlas/Scholar/Forge 硬编码 mock）→ 删除该卡片

## G3：记忆抽取质量优化
- importance 阈值：< 0.3 不写入 DB
- prompt 加反例引导（不抽取寒暄/问候）
- tags 中文化：LLM 输出同时给中文 tags
- 轻量门：回复长度 < 30 字不触发抽取（可选）

## G4：知识库编辑器统一 + 关联功能
- 抽公共 MonacoEditorWrapper 到 src/components/monaco-editor.tsx
- knowledge-view MDXEditor → Monaco（import 共享组件）
- feed-view 补"收录到知识库"按钮（news/paper 分流）
- memory-view 新增"加入知识库"按钮

## G5：死代码清理
- 删除视图：news-view.tsx / papers-view.tsx / templates-view.tsx（收录功能已迁移到 feed-view）
- 删除 lib：zai.ts / anti-lazy.ts / rails.ts / sandbox.ts（全零引用）
- 删除孤立 API：cli-tools / plugins / conversations/mentionable
- 删除未使用常量：MESSAGE_HISTORY_LIMIT / LRU_CACHE_MAX_SIZE / LRU_CACHE_TTL_MS / PROVIDER_CONFIG_CACHE_TTL / GROUP_REPLY_MAX_CHARS
- 3 处绕过 local-runtime 改用 localRuntime.memory 接口
- 保留 agent-hooks.ts（动态导入，非死代码）

## 验收
- build 通过
- 版本号全项目一致为 7.4.0
- 无 'glm-4.6' 硬编码（除常量定义本身和测试/文档历史）
- 无死代码视图/lib/API
- 记忆抽取有质量门槛
- 知识库编辑器与工作空间统一 Monaco
