import { db } from '@/lib/db'

export type SessionIdentity = {
  userId: string
  role: string
}

export type AuthorizedAgent = {
  id: string
  createdBy: string
}

/** Returns the agent only when the session is allowed to access it. */
export async function requireAgentAccess(
  agentId: string,
  session: SessionIdentity,
): Promise<AuthorizedAgent | null> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { id: true, createdBy: true },
  })

  if (!agent) return null
  if (
    session.role === 'admin' ||
    agent.createdBy === session.userId ||
    agent.createdBy === ''
  ) return agent
  return null
}

/** Returns the agent only when the session may mutate it (owner or admin). */
export async function requireAgentWriteAccess(
  agentId: string,
  session: SessionIdentity,
): Promise<AuthorizedAgent | null> {
  const agent = await requireAgentAccess(agentId, session)
  if (!agent) return null
  if (session.role === 'admin' || agent.createdBy === session.userId) return agent
  return null
}
