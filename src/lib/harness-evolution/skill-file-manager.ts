import { readFile, writeFile, ensureWorkspace } from '@/lib/workspace'

export async function writeSkillFile(agentId: string, name: string, content: string) {
  await ensureWorkspace(agentId)
  await writeFile(agentId, `skills/${name}.md`, content)
}

export async function readSkillFile(agentId: string, name: string) {
  return readFile(agentId, `skills/${name}.md`)
}
