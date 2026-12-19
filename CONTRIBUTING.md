# 🤝 贡献指南

感谢你对 T-agent 项目的关注！本文档将帮助你参与项目开发。

---

## 🌟 贡献方式

| 方式 | 说明 |
|------|------|
| 🐛 [提交 Issue](https://gitcode.com/u012823422/T-agent/issues) | 报告 Bug 或提出新功能建议 |
| 🔀 [提交 PR](https://gitcode.com/u012823422/T-agent/pulls) | 修复 Bug 或实现新功能 |
| 📝 完善文档 | 改进 README、ARCHITECTURE 等文档 |
| 🧩 贡献技能 | 向技能生态贡献新技能 |
| 🔌 贡献 MCP | 向 MCP 目录贡献新服务器 |
| ⭐ Star 项目 | 让更多人看到这个项目 |

---

## 🛠️ 开发环境准备

### 前置要求

- **Node.js** ≥ 20.x（推荐 22.x）
- **Bun** ≥ 1.3（包管理器）
- **Git**
- **操作系统**：macOS / Linux / Windows

### 本地启动

```bash
# 1. Fork 并 Clone 仓库
git clone https://gitcode.com/<your-username>/T-agent.git
cd T-agent

# 2. 安装依赖
bun install

# 3. 配置环境变量
cp .env.example .env
# 编辑 .env，设置必要的配置

# 4. 初始化数据库
bun run db:push
bun run scripts/seed.ts

# 5. 启动开发服务器
bun run dev
```

访问 `http://localhost:3000`

---

## 📋 开发规范

### 代码风格

- **语言**：TypeScript 5（严格模式）
- **框架**：Next.js 16 App Router
- **样式**：Tailwind CSS 4 + shadcn/ui
- **注释**：中文注释，文件头说明用途
- **命名**：
  - 文件：`kebab-case.ts`
  - 组件：`PascalCase.tsx`
  - 函数：`camelCase`
  - 常量：`UPPER_SNAKE_CASE`
  - 类型：`PascalCase`

### 文件头注释模板

```typescript
// ====================================================
// 模块名称：简短描述
// 
// 功能：
// 1. xxx
// 2. xxx
//
// 使用方式：
// - import { xxx } from '@/lib/xxx'
// ====================================================
```

### 提交规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 格式：

```
<type>(<scope>): <subject>

<body>

<footer>
```

**Type 列表**：

| Type | 说明 |
|------|------|
| `feat` | 新功能 |
| `fix` | Bug 修复 |
| `docs` | 文档更新 |
| `style` | 代码格式（不影响功能） |
| `refactor` | 重构（非新功能、非修复） |
| `perf` | 性能优化 |
| `test` | 测试相关 |
| `chore` | 构建/工具/依赖等杂项 |
| `ci` | CI/CD 相关 |

**示例**：

```
feat(constraint): 新增 FSM 状态机，支持 7 状态转换

- 实现 idle/thinking/acting/observing/responding/error/done 状态
- 合法转换映射，非法转换抛出 IllegalTransitionError
- maxTransitions 限制，防止无限循环

Closes #123
```

### 分支规范

```
main              # 生产分支（保护）
develop           # 开发分支
feat/<name>       # 新功能分支
fix/<name>        # Bug 修复分支
docs/<name>       # 文档分支
refactor/<name>   # 重构分支
```

---

## 🧪 测试规范

### 运行测试

```bash
# 运行所有测试
bun run test

# 监听模式
bun run test:watch

# 覆盖率报告
bun run test:coverage
```

### 编写测试

- 测试文件放在 `tests/` 目录
- 文件名：`<module-name>.test.ts`
- 使用 Vitest 4 API
- 覆盖核心逻辑和边界情况

**示例**：

```typescript
import { describe, it, expect } from 'vitest'
import { validateCronExpression } from '@/lib/scheduler'

describe('cron 表达式校验', () => {
  it('合法表达式应通过校验', () => {
    expect(validateCronExpression('0 9 * * 1-5').valid).toBe(true)
  })

  it('非法表达式应返回错误', () => {
    const result = validateCronExpression('invalid')
    expect(result.valid).toBe(false)
    expect(result.error).toBeDefined()
  })
})
```

### 测试覆盖率要求

| 模块 | 要求 |
|------|------|
| 核心库 (`src/lib/`) | ≥ 80% |
| API 路由 | ≥ 60% |
| 组件 | ≥ 40% |
| 工具函数 | ≥ 90% |

---

## 🧩 贡献技能

### 技能定义格式

在 `src/lib/skills-catalog.ts` 中添加：

```typescript
{
  id: 'your-skill',
  name: 'your-skill',
  displayName: '你的技能名称',
  description: '清晰描述技能的用途和能力',
  category: 'dev-lifecycle',  // 选择合适的分类
  priority: 'recommended',    // core / recommended / optional
  source: 'community',
  author: '你的名字',
  tags: ['tag1', 'tag2'],
  trigger: '触发条件描述',
  capabilities: ['能力1', '能力2'],
  enabled: false,
}
```

### 技能分类

| 分类 | 说明 |
|------|------|
| `dev-lifecycle` | 开发生命周期（规划/编码/测试/部署） |
| `quality-security` | 质量与安全（审计/性能/无障碍） |
| `tools-platform` | 工具与平台（Git/Docker/CI-CD） |
| `creative-media` | 创意与媒体（UI/PPT/文档） |
| `knowledge` | 知识增强（记忆/压缩/核查） |
| `role-preset` | 角色预设（架构师/DevOps） |

---

## 🔌 贡献 MCP 服务器

### MCP 定义格式

在 `src/lib/mcp-catalog.ts` 中添加：

```typescript
{
  id: 'your-mcp',
  name: 'your-mcp',
  displayName: '你的 MCP 名称',
  description: '清晰描述 MCP 的用途',
  category: 'storage',  // 选择合适的分类
  status: 'active',
  installCommand: 'claude mcp add your-mcp -- npx -y @your/mcp-server',
  supportedAgents: ['claude-code', 'cursor', 'trae', /* ... */],
  capabilities: ['能力1', '能力2'],
  popularity: 0,
  officialUrl: 'https://github.com/your/mcp-server',
  configExample: '{\n  "key": "value"\n}',
}
```

---

## 📝 PR 提交流程

### 1. 准备

```bash
# 从 develop 创建分支
git checkout develop
git pull origin develop
git checkout -b feat/your-feature

# 编码...
# 测试...
git add .
git commit -m "feat(xxx): 新增 xxx 功能"
```

### 2. 提交前检查

```bash
# 代码检查
bun run lint

# 运行测试
bun run test

# 构建验证
bun run build
```

**确保**：
- ✅ 所有测试通过
- ✅ 构建成功
- ✅ Lint 无错误
- ✅ 类型检查通过（`npx tsc --noEmit`）

### 3. 提交 PR

```bash
git push origin feat/your-feature
```

在 GitCode 上创建 PR，填写：
- **标题**：`feat(xxx): 简短描述`
- **描述**：
  - 改了什么
  - 为什么改
  - 如何测试
  - 截图（如涉及 UI）

### 4. Code Review

- 等待维护者 review
- 根据 feedback 修改
- 在同一分支追加 commit
- PR 会自动更新

---

## 🏗️ 项目架构

请阅读 [ARCHITECTURE.md](./ARCHITECTURE.md) 了解：
- 整体架构图
- 物理约束层设计
- ReAct 循环数据流
- 安全架构
- 可观测性架构
- 多租户架构

---

## 📜 行为准则

- 🤝 友善和尊重
- 📖 开放和协作
- 🎯 聚焦问题和解决方案
- 🙏 承认错误并学习
- ⭐ 关注用户价值

---

## ❓ 有问题？

| 渠道 | 适用场景 |
|------|---------|
| [Issues](https://gitcode.com/u012823422/T-agent/issues) | Bug 报告、功能建议 |
| [Discussions](https://gitcode.com/u012823422/T-agent/discussions) | 技术讨论、问答 |
| [Pull Requests](https://gitcode.com/u012823422/T-agent/pulls) | 代码贡献 |

---

## 🙏 致谢

感谢所有为 T-agent 贡献代码、文档、建议和 Star 的朋友们！

*Built with Heart and AI · T-agent v8.1.3*
