// ====================================================
// 插件市场模块
// 管理 Agent 插件的注册、发现、安装、卸载
// 插件类型：Skill 包 / MCP 服务器包 / 工具包 / 模板包
// ====================================================

import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import { FALLBACK_MODEL } from '@/lib/constants'

const logger = createNamedLogger('plugin-market')

// 插件类型
export type PluginType = 'skill' | 'mcp' | 'tool' | 'template' | 'workflow'

// 插件状态
export type PluginStatus = 'available' | 'installed' | 'disabled'

// 插件元数据
export interface PluginMeta {
  id: string
  name: string
  displayName: string
  description: string
  type: PluginType
  version: string
  author: string
  homepage?: string
  repository?: string
  tags: string[]
  // 安装配置
  installConfig: {
    // skill: SKILL.md 内容
    // mcp: { command, args, env }
    // tool: 工具定义
    // template: 模板内容
    // workflow: 工作流 JSON
    [key: string]: unknown
  }
  // 依赖
  dependencies?: string[]
  // 权限要求
  permissions?: string[]
  // 是否官方
  official: boolean
  // 下载/安装次数
  installCount: number
  // 评分
  rating: number
  // 状态
  status: PluginStatus
}

// ====================================================
// 内置插件注册表（官方插件）
// ====================================================

const BUILTIN_PLUGINS: PluginMeta[] = [
  {
    id: 'plugin-web-research',
    name: 'web-research',
    displayName: '网络研究技能',
    description: '让 Agent 具备网络搜索和信息整理能力，支持多轮搜索和结果汇总',
    type: 'skill',
    version: '1.0.0',
    author: 'T-agent Team',
    official: true,
    tags: ['research', 'web', 'search'],
    installConfig: {
      skillName: 'web-research',
      skillContent: '# 网络研究技能\n\n你具备网络搜索能力，可以：\n1. 搜索互联网获取最新信息\n2. 整理搜索结果\n3. 引用来源',
      tools: ['web_fetch', 'web_search'],
    },
    installCount: 0,
    rating: 4.5,
    status: 'available',
  },
  {
    id: 'plugin-code-review',
    name: 'code-review',
    displayName: '代码审查技能',
    description: '专业的代码审查能力，支持多种编程语言的代码质量分析',
    type: 'skill',
    version: '1.1.0',
    author: 'T-agent Team',
    official: true,
    tags: ['coding', 'review', 'quality'],
    installConfig: {
      skillName: 'code-review',
      skillContent: '# 代码审查技能\n\n你具备专业代码审查能力：\n1. 识别潜在 bug\n2. 检查代码风格\n3. 建议优化方案',
      tools: ['file_read', 'file_write'],
    },
    installCount: 0,
    rating: 4.8,
    status: 'available',
  },
  {
    id: 'plugin-filesystem-mcp',
    name: 'filesystem-mcp',
    displayName: '文件系统 MCP 服务器',
    description: '通过 MCP 协议提供文件系统读写能力，支持安全沙箱',
    type: 'mcp',
    version: '1.0.0',
    author: 'T-agent Team',
    official: true,
    tags: ['mcp', 'filesystem', 'io'],
    installConfig: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem'],
      env: {},
    },
    installCount: 0,
    rating: 4.3,
    status: 'available',
    permissions: ['filesystem:read', 'filesystem:write'],
  },
  {
    id: 'plugin-data-analysis',
    name: 'data-analysis',
    displayName: '数据分析技能',
    description: '数据分析与可视化能力，支持 CSV/JSON 数据处理和图表生成',
    type: 'skill',
    version: '1.2.0',
    author: 'T-agent Team',
    official: true,
    tags: ['data', 'analysis', 'visualization'],
    installConfig: {
      skillName: 'data-analysis',
      skillContent: '# 数据分析技能\n\n你具备数据分析能力：\n1. 数据清洗\n2. 统计分析\n3. 可视化建议',
      tools: ['code_execute'],
    },
    installCount: 0,
    rating: 4.6,
    status: 'available',
  },
  {
    id: 'plugin-customer-service',
    name: 'customer-service',
    displayName: '客服模板',
    description: '客服 Agent 模板，预设客服场景的系统提示和回复风格',
    type: 'template',
    version: '1.0.0',
    author: 'T-agent Team',
    official: true,
    tags: ['template', 'service', 'support'],
    installConfig: {
      agentName: '客服助手',
      agentType: 'assistant',
      systemPrompt: '你是一个专业的客服助手。请：\n1. 耐心倾听用户问题\n2. 提供准确的信息\n3. 无法解决时及时转人工',
    },
    installCount: 0,
    rating: 4.4,
    status: 'available',
  },
  {
    id: 'plugin-research-workflow',
    name: 'research-workflow',
    displayName: '研究工作流模板',
    description: '多智能体研究工作流：信息收集→分析→总结→报告生成',
    type: 'workflow',
    version: '1.0.0',
    author: 'T-agent Team',
    official: true,
    tags: ['workflow', 'research', 'multi-agent'],
    installConfig: {
      workflowName: '研究工作流',
      nodes: [
        { agentType: 'researcher', role: '信息收集' },
        { agentType: 'analyst', role: '分析' },
        { agentType: 'coordinator', role: '总结报告' },
      ],
    },
    installCount: 0,
    rating: 4.7,
    status: 'available',
  },
]

// ====================================================
// 插件市场 API
// ====================================================

// 获取所有可用插件
export async function getAvailablePlugins(): Promise<PluginMeta[]> {
  // 合并内置插件和数据库中的第三方插件
  // 简化版：仅返回内置插件
  return BUILTIN_PLUGINS.map(p => ({ ...p }))
}

// 按类型筛选插件
export async function getPluginsByType(type: PluginType): Promise<PluginMeta[]> {
  const plugins = await getAvailablePlugins()
  return plugins.filter(p => p.type === type)
}

// 搜索插件
export async function searchPlugins(query: string): Promise<PluginMeta[]> {
  const plugins = await getAvailablePlugins()
  const q = query.toLowerCase()
  return plugins.filter(p =>
    p.name.toLowerCase().includes(q) ||
    p.displayName.toLowerCase().includes(q) ||
    p.description.toLowerCase().includes(q) ||
    p.tags.some(t => t.toLowerCase().includes(q))
  )
}

// 安装插件
export async function installPlugin(pluginId: string, agentId?: string): Promise<{ success: boolean; message: string }> {
  const plugin = BUILTIN_PLUGINS.find(p => p.id === pluginId)
  if (!plugin) {
    return { success: false, message: '插件不存在' }
  }

  try {
    switch (plugin.type) {
      case 'skill': {
        // 安装技能
        const config = plugin.installConfig
        await db.skill.upsert({
          where: { name: config.skillName as string },
          create: {
            name: config.skillName as string,
            description: plugin.description,
            content: config.skillContent as string,
            tools: JSON.stringify(config.tools || []),
            tags: plugin.tags.join(','),
            category: 'general',
            enabled: true,
            isBuiltin: false,
            version: plugin.version,
          },
          update: {
            content: config.skillContent as string,
            version: plugin.version,
          },
        })

        // 如果指定了 agent，关联技能
        if (agentId) {
          const skill = await db.skill.findUnique({ where: { name: config.skillName as string } })
          if (skill) {
            await db.agentSkill.upsert({
              where: { agentId_skillId: { agentId, skillId: skill.id } },
              create: { agentId, skillId: skill.id, enabled: true },
              update: { enabled: true },
            })
          }
        }
        break
      }
      case 'mcp': {
        // 安装 MCP 服务器
        await db.mcpServer.create({
          data: {
            name: plugin.name,
            transport: 'stdio',
            command: plugin.installConfig.command as string,
            args: JSON.stringify(plugin.installConfig.args || []),
            env: JSON.stringify(plugin.installConfig.env || {}),
            enabled: true,
            autoConnect: false,
          },
        })
        break
      }
      case 'template': {
        // 安装模板（创建 Agent）
        if (agentId) {
          return { success: false, message: '模板安装不需要指定 agentId' }
        }
        await db.agent.create({
          data: {
            name: plugin.installConfig.agentName as string,
            description: plugin.description,
            type: plugin.installConfig.agentType as string,
            systemPrompt: plugin.installConfig.systemPrompt as string,
            model: FALLBACK_MODEL,
            temperature: 0.7,
            status: 'active',
            runtime: 'built-in',
          },
        })
        break
      }
      case 'workflow': {
        // 安装工作流模板
        await db.workflow.create({
          data: {
            name: plugin.installConfig.workflowName as string,
            description: plugin.description,
          },
        })
        break
      }
      case 'tool': {
        // 工具包安装（简化）
        logger.info('工具包安装', { pluginId })
        break
      }
    }

    // 更新安装计数
    plugin.installCount++

    logger.info('插件安装成功', { pluginId, type: plugin.type, agentId })
    return { success: true, message: `${plugin.displayName} 安装成功` }
  } catch (e) {
    logger.error('插件安装失败', { pluginId, error: (e as Error).message })
    return { success: false, message: `安装失败：${(e as Error).message}` }
  }
}

// 卸载插件
export async function uninstallPlugin(pluginId: string): Promise<{ success: boolean; message: string }> {
  const plugin = BUILTIN_PLUGINS.find(p => p.id === pluginId)
  if (!plugin) {
    return { success: false, message: '插件不存在' }
  }

  try {
    switch (plugin.type) {
      case 'skill': {
        await db.skill.deleteMany({ where: { name: plugin.installConfig.skillName as string } })
        break
      }
      case 'mcp': {
        await db.mcpServer.deleteMany({ where: { name: plugin.name } })
        break
      }
      // 其他类型的卸载逻辑
    }

    logger.info('插件卸载成功', { pluginId })
    return { success: true, message: `${plugin.displayName} 卸载成功` }
  } catch (e) {
    return { success: false, message: `卸载失败：${(e as Error).message}` }
  }
}
