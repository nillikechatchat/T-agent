# 用户指令记忆

本文件记录了用户的指令、偏好和教导，用于在未来的交互中提供参考。

## 条目

[Hermes SDK 默认走智谱 API]
- Date: 2026-06-28
- Context: 用户要求 Hermes SDK 默认使用智谱的 API
- Instructions:
  - Hermes 运行时默认模型指向自动维护的 `hermes-zhipu` 自定义服务商
  - 默认模型为 `custom:hermes-zhipu:glm-4.6`
  - 自动从环境变量 ZAI_API_KEY / ZHIPU_API_KEY 或旧版 Setting 中读取智谱 API Key

[模型配置逻辑统一为自定义服务商]
- Date: 2026-06-28
- Context: 用户反馈"模型有点不明确"，要求移除内置服务商，只保留自定义服务商
- Instructions:
  - 模型配置统一走自定义 OpenAI 兼容服务商，不再有内置厂商注册表
  - 自定义服务商支持关联模型信息（models JSON 数组含 id/name/价格）
  - 历史保存的裸模型 ID（如 glm-4.6、deepseek-chat）通过 findCustomProviderForModel 兼容匹配
  - 设置页只展示自定义服务商管理区域，移除内置厂商 API 配置卡片
   - 默认模型选择器、智能体模型选择器、对话模型切换器均改为自定义服务商模型列表

[代码变动必须同步文档与变更记录]
- Date: 2026-07-13
- Context: 用户要求每次代码修改都需配套文档和变更记录
- Instructions:
  - 任何代码改动必须同步更新 CHANGELOG.md 对应版本条目
  - 涉及架构/模块变化的改动必须同步更新 ARCHITECTURE.md
   - 版本号变更必须同步 package.json、constants.ts、version.ts、README.md、ARCHITECTURE.md（顶部+底部）、CONTRIBUTING.md、CHANGELOG.md 共 7 处

[Token 效率优化偏好]
- Date: 2026-07-28
- Context: 用户要求优化项目的模型调用效率
- Instructions:
  - 模型调用优化以最少 token 达到经质量验证的最佳结果为目标
  - 方案需要时可查询近期论文、研究和技术文章作为依据
