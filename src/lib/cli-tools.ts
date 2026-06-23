// ====================================================
// CLI 工具链集成模块
// 借鉴 SCALE OS 的 8 个 CLI 工具推荐方法论，
// 为 Agent 提供标准化的命令行工具发现、安装、检测能力。
//
// 工具分类：
// - search：代码/文件搜索（rg、fd）
// - view：内容查看（bat）
// - process：数据处理（jq）
// - git：版本控制（gh）
// - cloud：云平台 CLI（aws-cli、gcloud）
// - error：错误追踪（sentry-cli）
//
// 其中 5 个为核心必装工具，3 个为可选云平台工具。
// ====================================================

import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('cli-tools')

// ====================================================
// 类型定义
// ====================================================

// 工具分类
export type CliToolCategory =
  | 'search'
  | 'view'
  | 'process'
  | 'git'
  | 'cloud'
  | 'error'

// 操作系统类型
export type SupportedOS = 'macos' | 'linux' | 'windows'

// CLI 工具定义
export interface CliTool {
  id: string
  name: string
  displayName: string
  description: string
  category: CliToolCategory
  capabilities: string[]
  installCommands: {
    macos: string // brew install xxx
    linux: string // apt install xxx
    windows: string // winget install xxx
  }
  downloadCount?: number
  officialUrl: string
  essential: boolean // 是否核心必装
}

// ====================================================
// 8 个 CLI 工具定义（借鉴 SCALE OS 推荐）
// ====================================================

const CLI_TOOLS: CliTool[] = [
  {
    id: 'gh',
    name: 'gh',
    displayName: 'GitHub CLI',
    description:
      'GitHub 官方命令行工具，支持 PR/Issue/Action 管理、仓库克隆、代码审查等，是 Git 工作流的核心增强。',
    category: 'git',
    capabilities: [
      '创建/合并 Pull Request',
      '管理 Issue',
      '查看 GitHub Actions',
      '克隆仓库',
      '代码审查',
    ],
    installCommands: {
      macos: 'brew install gh',
      linux: 'sudo apt install gh',
      windows: 'winget install GitHub.cli',
    },
    downloadCount: 45000000,
    officialUrl: 'https://cli.github.com',
    essential: true,
  },
  {
    id: 'jq',
    name: 'jq',
    displayName: 'jq JSON 处理器',
    description:
      '轻量级的命令行 JSON 处理工具，支持过滤、转换、查询 JSON 数据，是处理 API 响应和配置文件的利器。',
    category: 'process',
    capabilities: [
      'JSON 过滤查询',
      'JSON 格式化美化',
      'JSON 字段提取',
      'JSON 数据转换',
    ],
    installCommands: {
      macos: 'brew install jq',
      linux: 'sudo apt install jq',
      windows: 'winget install jqlang.jq',
    },
    downloadCount: 38000000,
    officialUrl: 'https://jqlang.github.io/jq/',
    essential: true,
  },
  {
    id: 'rg',
    name: 'rg',
    displayName: 'ripgrep 代码搜索',
    description:
      '比 grep 快 10 倍以上的递归搜索工具，默认忽略 .gitignore，支持正则、多文件搜索，是代码搜索的首选。',
    category: 'search',
    capabilities: [
      '正则表达式搜索',
      '递归目录搜索',
      '自动忽略 .gitignore',
      '多文件并行搜索',
      '彩色高亮输出',
    ],
    installCommands: {
      macos: 'brew install ripgrep',
      linux: 'sudo apt install ripgrep',
      windows: 'winget install BurntSushi.ripgrep.MSVC',
    },
    downloadCount: 52000000,
    officialUrl: 'https://github.com/BurntSushi/ripgrep',
    essential: true,
  },
  {
    id: 'fd',
    name: 'fd',
    displayName: 'fd 文件查找',
    description:
      '比 find 更快更易用的文件查找工具，默认忽略隐藏文件和 .gitignore，支持彩色输出和并行搜索。',
    category: 'search',
    capabilities: [
      '快速文件查找',
      '正则表达式匹配',
      '自动忽略 .gitignore',
      '并行搜索',
      '彩色高亮输出',
    ],
    installCommands: {
      macos: 'brew install fd',
      linux: 'sudo apt install fd-find',
      windows: 'winget install sharkdp.fd',
    },
    downloadCount: 28000000,
    officialUrl: 'https://github.com/sharkdp/fd',
    essential: true,
  },
  {
    id: 'bat',
    name: 'bat',
    displayName: 'bat 增强 cat',
    description:
      'cat 的增强替代品，支持语法高亮、Git 集成、行号显示、分页，是查看文件内容的最佳工具。',
    category: 'view',
    capabilities: [
      '语法高亮',
      'Git 变更标记',
      '行号显示',
      '自动分页',
      '多文件合并查看',
    ],
    installCommands: {
      macos: 'brew install bat',
      linux: 'sudo apt install bat',
      windows: 'winget install sharkdp.bat',
    },
    downloadCount: 31000000,
    officialUrl: 'https://github.com/sharkdp/bat',
    essential: true,
  },
  {
    id: 'aws-cli',
    name: 'aws',
    displayName: 'AWS CLI',
    description:
      'Amazon Web Services 官方命令行工具，管理 EC2/S3/Lambda 等云资源，是 AWS 云平台操作的必备工具。',
    category: 'cloud',
    capabilities: [
      '管理 EC2 实例',
      '操作 S3 存储',
      '管理 Lambda 函数',
      '配置 IAM 权限',
      '查看 CloudWatch 日志',
    ],
    installCommands: {
      macos: 'brew install awscli',
      linux: 'sudo apt install awscli',
      windows: 'winget install Amazon.AWSCLI',
    },
    downloadCount: 19000000,
    officialUrl: 'https://aws.amazon.com/cli/',
    essential: false,
  },
  {
    id: 'gcloud',
    name: 'gcloud',
    displayName: 'Google Cloud CLI',
    description:
      'Google Cloud Platform 官方命令行工具，管理 GCE/GCS/Cloud Functions 等资源，支持 App Engine 部署。',
    category: 'cloud',
    capabilities: [
      '管理 Compute Engine',
      '操作 Cloud Storage',
      '管理 Cloud Functions',
      '部署 App Engine',
      '管理 Kubernetes 集群',
    ],
    installCommands: {
      macos: 'brew install google-cloud-sdk',
      linux: 'sudo apt install google-cloud-cli',
      windows: 'winget install Google.CloudSDK',
    },
    downloadCount: 12000000,
    officialUrl: 'https://cloud.google.com/sdk/docs/install',
    essential: false,
  },
  {
    id: 'sentry-cli',
    name: 'sentry',
    displayName: 'Sentry CLI',
    description:
      'Sentry 错误追踪平台官方命令行工具，支持上传 sourcemap、管理 release、查询错误事件。',
    category: 'error',
    capabilities: [
      '上传 sourcemap',
      '管理 release 版本',
      '查询错误事件',
      '配置项目',
      '集成 CI/CD',
    ],
    installCommands: {
      macos: 'brew install sentry-cli',
      linux: 'curl -sL https://sentry.io/get-cli/ | bash',
      windows: 'winget install Sentry.sentry-cli',
    },
    downloadCount: 8500000,
    officialUrl: 'https://docs.sentry.io/cli/',
    essential: false,
  },
]

// ====================================================
// 工具统计常量
// ====================================================

export const CLI_TOOLS_STATS = {
  total: CLI_TOOLS.length,
  essential: CLI_TOOLS.filter((t) => t.essential).length,
  optional: CLI_TOOLS.filter((t) => !t.essential).length,
  categories: [...new Set(CLI_TOOLS.map((t) => t.category))] as CliToolCategory[],
  totalDownloadCount: CLI_TOOLS.reduce((sum, t) => sum + (t.downloadCount || 0), 0),
}

// ====================================================
// API 函数
// ====================================================

// 获取所有 CLI 工具列表
export function getAllCliTools(): CliTool[] {
  return CLI_TOOLS.map((t) => ({ ...t }))
}

// 获取核心必装工具（5 个）
export function getEssentialTools(): CliTool[] {
  return CLI_TOOLS.filter((t) => t.essential).map((t) => ({ ...t }))
}

// 按 ID 获取工具
export function getToolById(id: string): CliTool | undefined {
  const tool = CLI_TOOLS.find((t) => t.id === id || t.name === id)
  return tool ? { ...tool } : undefined
}

// 按分类获取工具
export function getToolsByCategory(category: CliToolCategory): CliTool[] {
  return CLI_TOOLS.filter((t) => t.category === category).map((t) => ({ ...t }))
}

// ====================================================
// 操作系统检测
// ====================================================

// 检测当前操作系统
export function detectOs(): SupportedOS {
  // 优先使用 Next.js 运行时的 process.platform
  const platform = process.platform
  if (platform === 'darwin') return 'macos'
  if (platform === 'win32') return 'windows'
  // linux / freebsd / openbsd 等都归为 linux
  return 'linux'
}

// ====================================================
// 安装脚本生成
// ====================================================

// 生成一键安装脚本
// os: 目标操作系统
// tools: 要安装的工具 ID 列表（默认安装 5 个核心工具）
export function getInstallScript(
  os: SupportedOS,
  tools?: string[]
): string {
  // 确定要安装的工具列表
  const toolIds = tools && tools.length > 0 ? tools : getEssentialTools().map((t) => t.id)
  const targetTools = toolIds
    .map((id) => getToolById(id))
    .filter((t): t is CliTool => t !== undefined)

  if (targetTools.length === 0) {
    return `# 未找到匹配的工具\n`
  }

  const header = generateScriptHeader(os, targetTools)
  const commands = targetTools
    .map((tool) => `# ${tool.displayName}\n${tool.installCommands[os]}`)
    .join('\n\n')

  return `${header}\n\n${commands}\n`
}

// 生成脚本头部注释
function generateScriptHeader(os: SupportedOS, tools: CliTool[]): string {
  const osLabel: Record<SupportedOS, string> = {
    macos: 'macOS (Homebrew)',
    linux: 'Linux (apt)',
    windows: 'Windows (winget)',
  }

  const lines = [
    `# ====================================================`,
    `# T-agent CLI 工具一键安装脚本`,
    `# 操作系统：${osLabel[os]}`,
    `# 安装工具：${tools.map((t) => t.displayName).join('、')}`,
    `# 借鉴 SCALE OS CLI 工具推荐方法论`,
    `# ====================================================`,
  ]

  return lines.join('\n')
}

// ====================================================
// 工具安装检测（仅服务端调用，浏览器端不可用）
// ====================================================

/**
 * 检测工具是否已安装
 * 使用 child_process.execFile 执行 `toolName --version`
 * 注意：仅在 API 路由（Node.js Runtime）中调用，浏览器端不可用
 */
export async function checkToolInstalled(toolName: string): Promise<boolean> {
  // 动态导入 child_process，避免浏览器端打包时引入 Node 模块
  const { execFile } = await import('child_process')

  return new Promise<boolean>((resolve) => {
    // 不同工具的版本检测命令可能不同，统一用 --version
    // Windows 上某些工具需要 .cmd 后缀，这里用 shell 选项兼容
    const args = ['--version']
    const options = {
      timeout: 5000, // 5 秒超时
      shell: process.platform === 'win32', // Windows 下启用 shell 以查找 PATH 中的命令
    }

    execFile(toolName, args, options, (error, stdout) => {
      if (error) {
        logger.debug('工具检测未安装', { toolName, error: error.message })
        resolve(false)
      } else {
        logger.debug('工具检测已安装', { toolName, version: stdout.trim() })
        resolve(true)
      }
    })
  })
}

// 批量检测工具安装状态
export async function checkToolsInstalled(
  toolNames: string[]
): Promise<Record<string, boolean>> {
  const results: Record<string, boolean> = {}
  // 并行检测所有工具
  const checks = toolNames.map(async (name) => {
    results[name] = await checkToolInstalled(name)
  })
  await Promise.all(checks)
  return results
}
