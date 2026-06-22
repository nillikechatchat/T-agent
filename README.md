<div align="center">

# 🧠 T-agent

### 可插拔运行时的本地 AI Agent 工作台

**多运行时接入 · 记忆与做梦 · 工作流编排 · 安全工具调用 · 可追溯执行日志**

[![Version](https://img.shields.io/badge/version-v3.4.0-emerald?style=flat-square)](https://gitcode.com/u012823422/T-agent)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](https://gitcode.com/u012823422/T-agent)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=flat-square)](https://www.typescriptlang.org)
[![Prisma](https://img.shields.io/badge/Prisma-6-teal?style=flat-square)](https://www.prisma.io)
[![Tailwind](https://img.shields.io/badge/Tailwind-4-cyan?style=flat-square)](https://tailwindcss.com)

</div>

---

## ✨ 核心特性

### 🏗️ 多运行时架构（7 种）

每个智能体可独立绑定运行时，支持 CLI 桥接 + 健康检查：

| 运行时 | 来源 | 核心能力 |
|--------|------|----------|
| **内置运行时** | 通用 OpenAI 兼容 | 对话 / Markdown / a2ui / 多模型 |
| **Hermes Agent** | NousResearch | 技能学习 / 记忆 / 工具 / MCP |
| **OpenClaw** | OpenClaw | 多模型 / TaskFlows / 插件 / 频道 |
| **Kimi Code** | 月之暗面 | 代码 / Shell / 搜索 / Agent |
| **MiniMax Code** | MiniMax | 多模态 / 视频 / 语音 / Agent Team |
| **MiMo Code** | 小米 | 持久记忆 / 无限上下文 / Compose |
| **AtomCode** | 开源 | Claude Code 替代 / 自验证 |

### 🧠 记忆与做梦模块

完整的记忆生命周期管理（艾宾浩斯遗忘曲线 + 做梦整理 + 洞察生成）

### 🔄 工作流编排

可视化多智能体协作画布，真实 LLM 链式执行，`@工作流名` 对话触发

### 💬 对话系统

- Markdown + a2ui 富 UI 渲染
- 文件上传 / 联网检索 / 快捷指令
- 多 Agent 群聊
- `@` 提及工作流/智能体

### 🔒 安全与认证

- 平台登录认证 + OTP 二次认证
- 敏感命令拦截 / API Key 加密存储 / 审计日志
- 执行超时 / 输出限制 / 环境隔离

### 📊 其他功能

- **12 个视图**：仪表盘 / 智能体 / 对话 / 任务 / 最新动态 / 用量分析 / 模板市场 / 工作流 / 对比 / 记忆与做梦 / Skill 市场 / 设置
- **任务自动提取**：对话后自动提取 action items，关联智能体
- **模型成本估算**：按定价计算 Token 消耗
- **智能体版本管理**：配置快照 + 一键回滚
- **Docker 部署** + **CI 流水线**

---

## 🛠️ 技术栈

| 层 | 技术 |
|----|------|
| 框架 | Next.js 16 (App Router / Turbopack) |
| 语言 | TypeScript 5 |
| 样式 | Tailwind CSS 4 + shadcn/ui |
| 数据库 | Prisma 6 + SQLite |
| 认证 | 自建 Session + OTP (otpauth) |
| Markdown | react-markdown + remark-gfm + Prism |
| 图表 | Recharts |
| 资讯源 | aihot.virxact.com API |

---

## 🚀 快速开始

### 一键安装

```bash
git clone https://gitcode.com/u012823422/T-agent.git
cd T-agent
chmod +x install.sh
./install.sh
```

### Docker 部署

```bash
docker-compose up -d
```

### 手动安装

```bash
bun install
cp .env.example .env  # 编辑配置
bun run db:push
bun run scripts/seed.ts
bun run dev
```

访问 `http://localhost:3000`，首次启动时从 `ADMIN_PASSWORD` 环境变量读取初始密码（不设则随机生成并打印到控制台）

---

## 📁 项目结构

```
T-agent/
├── src/
│   ├── app/              # Next.js App Router + API 路由
│   │   ├── api/          # 20+ API 端点
│   │   ├── login/        # 登录页面
│   │   └── page.tsx      # 主页面（12 视图路由）
│   ├── components/
│   │   ├── app/          # 应用组件
│   │   ├── chat/         # Markdown + a2ui 渲染
│   │   ├── ui/           # shadcn/ui 组件库
│   │   └── views/        # 12 个视图组件
│   ├── lib/
│   │   ├── runtime.ts    # 运行时适配器（7 种）
│   │   ├── local-runtime.ts # 记忆+做梦模块
│   │   ├── hermes.ts     # Hermes 底座运行时
│   │   ├── llm.ts        # 通用多厂商模型路由
│   │   ├── security.ts   # 安全边界模块
│   │   ├── auth.ts       # 认证+OTP
│   │   └── version.ts    # 统一版本管理
│   └── middleware.ts     # 认证拦截
├── prisma/schema.prisma  # 数据库 Schema
├── Dockerfile            # Docker 构建
├── docker-compose.yml    # Docker Compose
├── install.sh            # 一键安装脚本
├── CHANGELOG.md          # 更新日志
└── .github/workflows/    # CI 流水线
```

---

## 📜 命令

```bash
bun run dev        # 开发服务器
bun run build      # 生产构建
bun run lint       # 代码检查
bun run db:push    # 数据库同步
bun run db:reset   # 数据库重置
```

---

## 📋 更新日志

详见 [CHANGELOG.md](./CHANGELOG.md)

---

## 📄 License

MIT License © 2025 T-agent

---

<div align="center">

**[⭐ Star](https://gitcode.com/u012823422/T-agent)** · 
**[📥 Clone](https://gitcode.com/u012823422/T-agent.git)** · 
**[🐛 Issues](https://gitcode.com/u012823422/T-agent/issues)**

</div>
