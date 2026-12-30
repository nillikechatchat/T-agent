# 在线升级校验与运行边界

## 当前流程

`POST /api/system/update/perform` 以 SSE 返回进度，执行以下事务式步骤：

1. 检查 Git 工作区、当前分支和本地/远程提交关系。
2. 在修改工作区前检查 Prisma schema 与迁移文件差异。
3. 备份当前 `.next` 构建。
4. 通过 `git merge --ff-only origin/main` 同步代码。
5. 安装依赖、生成 Prisma Client、执行 Next.js 构建并整理 standalone 产物。
6. 成功后保留旧进程继续服务，等待重启切换到新构建。
7. 任一步失败时恢复升级前的 Git 提交和旧 `.next` 构建。

## 安全拒绝条件

以下情况会在修改文件前直接拒绝：

- 当前不在 `main` 分支。
- 工作区存在未提交或未跟踪变更。
- 本地与远程历史已分叉。
- 目标版本包含 `prisma/schema.prisma`、PostgreSQL schema 或迁移目录变更。

包含数据库变更的升级必须由管理员先备份数据库，再按发布说明执行迁移，不能交给无人值守流程。

## 重要边界

当前实现是“在线暂存升级 + 重启切换”，不是零停机热替换。Next.js 服务进程启动后不能安全替换自身代码，因此管理员仍需通过进程管理器或重启脚本让新构建生效。

升级检查已对真实仓库验证：

- `origin/main` 可访问。
- 本地与远程提交可正常比较。
- Prisma schema 差异检查可执行。
- 脏工作区会被预检拒绝，避免覆盖当前开发或运行数据。

本次校验使用以下只读命令与自动化用例，不会触发代码同步或构建替换：

- `git fetch origin main` 成功，远程 `main` 可读取。
- `git rev-list --left-right --count HEAD...origin/main` 能返回领先/落后计数。
- `git diff --name-only HEAD origin/main -- prisma/schema.prisma prisma/schema.postgresql.prisma prisma/migrations` 在无数据库变更时返回空结果。
- `tests/updater.test.ts` 覆盖允许升级、分支不匹配、脏工作区、已是最新、本地领先、历史分叉、数据库变更以及预检优先级；诊断测试共 7 项通过。
- 当前工作区有未提交改动时，预检会按设计返回 `dirty_worktree`，因此不会在开发工作区执行真实的 `performUpdate()`。

上线前应在干净发布工作区执行一次真实升级演练，并验证进程管理器能在构建完成后安全重启；当前自动化只保证“暂存构建成功后等待重启”的流程，不把重启前状态宣称为已切换完成。

## 回滚

- 构建或依赖安装失败：自动恢复旧提交与旧 `.next`。
- 重启后出现运行问题：使用部署系统回滚到上一镜像/提交，或检出升级前提交后重新构建。
- 智能体配置回滚与平台代码回滚相互独立，继续使用 `AgentVersion` 和 RSI 发布回滚。
