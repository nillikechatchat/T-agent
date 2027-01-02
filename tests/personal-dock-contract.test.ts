import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

describe('personal dock action contract', () => {
  it('keeps snooze and execute actions wired to the personal action endpoints', async () => {
    const source = await readFile(
      path.join(process.cwd(), 'src', 'components', 'chat', 'personal-dock.tsx'),
      'utf8'
    )
    expect(source).toContain('/api/agents/${agentId}/personal/actions/snooze')
    expect(source).toContain('/api/agents/${agentId}/personal/actions/execute')
    expect(source).toContain('snoozedActions')
    expect(source).toContain('key: action.key')
  })
})
