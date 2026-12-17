import { Role } from './src/role.ts'
import { Team, findBestMemberForTask } from './src/team.ts'

export default [
  {
    id: 'release-team-routing',
    given: 'an agent can verify and publish while a human reviewer can only verify',
    when: 'the team selects a member after the agent changes availability',
    then: 'the best active available match wins and an unmatched request stays unassigned',
    domains: {
      status: ['active', 'away', 'inactive'],
      availability: ['available', 'busy', 'offline'],
      task: ['release', 'publish', 'bill'],
    },
    model: ({ status, availability, task }) => {
      if (task === 'bill') return null
      if (status === 'active' && availability === 'available') return 'publisher'
      return task === 'release' ? 'reviewer' : null
    },
    observe: async ({ status, availability, task }) => {
      const team = Team({ name: 'Release' })
      for (const [id, type, skills] of [
        ['reviewer', 'human', ['verify']],
        ['publisher', 'agent', ['verify', 'publish']],
      ]) {
        team.addMember({
          id,
          type,
          name: id,
          role: Role({ name: id, description: 'Release team', skills }),
          status: 'active',
          availability: 'available',
        })
      }
      team.updateMember('publisher', { status, availability })
      const required = task === 'release' ? ['verify', 'publish'] : [task]
      return findBestMemberForTask(team, required)?.id ?? null
    },
  },
]
