export type SlashCommandKind = 'action' | 'quick'

export interface SlashCommand {
  id: string
  command: string
  label: string
  description: string
  kind: SlashCommandKind
  quickCommand?: string
  keywords?: string[]
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: 'new',
    command: '/new',
    label: '新对话',
    description: '开启一个全新的会话草稿',
    kind: 'action',
    keywords: ['new', '新会话', '新建'],
  },
  {
    id: 'help',
    command: '/help',
    label: '快捷指令',
    description: '查看可用的斜杠指令',
    kind: 'action',
    keywords: ['help', '命令', '指令'],
  },
  {
    id: 'search',
    command: '/search',
    label: '搜索',
    description: '联网搜索最新信息',
    kind: 'quick',
    quickCommand: 'search',
    keywords: ['web', '联网', '检索'],
  },
  {
    id: 'summarize',
    command: '/summarize',
    label: '总结',
    description: '总结当前对话或输入内容',
    kind: 'quick',
    quickCommand: 'summarize',
    keywords: ['summary', '摘要'],
  },
  {
    id: 'translate',
    command: '/translate',
    label: '翻译',
    description: '翻译输入内容并保留专业术语',
    kind: 'quick',
    quickCommand: 'translate',
    keywords: ['translate', '英文'],
  },
  {
    id: 'code',
    command: '/code',
    label: '代码',
    description: '根据需求生成代码',
    kind: 'quick',
    quickCommand: 'code',
    keywords: ['generate', '编程'],
  },
  {
    id: 'analyze',
    command: '/analyze',
    label: '分析',
    description: '结构化分析数据或文本',
    kind: 'quick',
    quickCommand: 'analyze',
    keywords: ['insight', '洞察'],
  },
  {
    id: 'brainstorm',
    command: '/brainstorm',
    label: '头脑风暴',
    description: '围绕主题给出多个创意方向',
    kind: 'quick',
    quickCommand: 'brainstorm',
    keywords: ['idea', '创意'],
  },
  {
    id: 'task',
    command: '/task',
    label: '建任务',
    description: '把输入内容创建为任务',
    kind: 'quick',
    quickCommand: 'task',
    keywords: ['todo', '待办'],
  },
  {
    id: 'dream',
    command: '/dream',
    label: '做梦',
    description: '触发智能体整理与巩固记忆',
    kind: 'quick',
    quickCommand: 'dream',
    keywords: ['memory', '记忆'],
  },
]

export function matchSlashCommands(input: string): SlashCommand[] {
  const trimmed = input.trimStart()
  if (!trimmed.startsWith('/') || /\s/.test(trimmed)) return []
  const query = trimmed.slice(1).toLowerCase()
  return SLASH_COMMANDS.filter((item) => {
    if (!query) return true
    return [item.command, item.label, item.description, ...(item.keywords ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query)
  })
}

export function parseSlashCommand(input: string): { command: SlashCommand; args: string } | null {
  const match = input.trim().match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/)
  if (!match) return null
  const command = SLASH_COMMANDS.find(
    (item) => item.command.slice(1).toLowerCase() === match[1].toLowerCase()
  )
  if (!command) return null
  return { command, args: (match[2] ?? '').trim() }
}
