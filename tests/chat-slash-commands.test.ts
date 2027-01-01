import { describe, expect, it } from 'vitest'
import { matchSlashCommands, parseSlashCommand } from '@/lib/chat-slash-commands'

describe('chat slash commands', () => {
  it('shows all commands for a bare slash and filters by label or keyword', () => {
    expect(matchSlashCommands('/').length).toBeGreaterThan(5)
    expect(matchSlashCommands('/sum').map((item) => item.id)).toEqual(['summarize'])
    expect(matchSlashCommands('/搜索').map((item) => item.id)).toEqual(['search'])
    expect(matchSlashCommands('/web').map((item) => item.id)).toEqual(['search'])
    expect(matchSlashCommands('/unknown')).toEqual([])
    expect(matchSlashCommands('/search foo')).toEqual([])
  })

  it('parses a known command with optional arguments', () => {
    expect(parseSlashCommand('/new')).toMatchObject({
      command: { id: 'new' },
      args: '',
    })
    expect(parseSlashCommand('/search 最近的 Agent 进展')).toMatchObject({
      command: { id: 'search' },
      args: '最近的 Agent 进展',
    })
    expect(parseSlashCommand('普通消息')).toBeNull()
    expect(parseSlashCommand('/not-a-command')).toBeNull()
  })
})
