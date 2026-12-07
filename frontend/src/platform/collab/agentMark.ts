import { translate as __ } from '@/platform/translation'

type AgentMark = { via: string; name: string | null } | null

export function agentAuthor(person: string, agent: AgentMark): string {
  if (!agent) return person
  return agent.name ? __('{0} for {1}', [agent.name, person]) : __('Agent for {0}', [person])
}
