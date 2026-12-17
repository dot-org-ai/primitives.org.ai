import { Role, getPermissions, hasPermission, mergeRoles } from './src/role.ts'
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
  {
    id: 'delegated-authority',
    given: 'an agent has release skills and zero or more explicit job assignments',
    when: 'the assigned roles are composed and a permission is requested',
    then: 'only explicit grants apply and neither skills nor duplicate assignments expand authority',
    domains: {
      jobs: [[], ['review'], ['publish'], ['review', 'publish'], ['review', 'review']],
      request: ['read:release', 'approve:release', 'deploy:production', 'deploy:*', 'pay:supplier'],
    },
    model: ({ jobs, request }) => {
      const authorized = {
        'read:release': jobs.length > 0,
        'approve:release': jobs.includes('review'),
        'deploy:production': jobs.includes('publish'),
      }
      return {
        allowed: authorized[request] ?? false,
        grants: Object.values(authorized).filter(Boolean).length,
      }
    },
    observe: async ({ jobs, request }) => {
      const agent = Role({
        name: 'Agent',
        description: 'Trained to assist with releases',
        skills: ['approve:release', 'deploy:production'],
      })
      const roles = jobs.map((job) =>
        Role({
          name: job,
          description: 'Release duty',
          skills: [job],
          permissions: ['read:release', job === 'review' ? 'approve:release' : 'deploy:production'],
        })
      )
      const delegate = mergeRoles('Delegate', agent, ...roles)
      return { allowed: hasPermission(delegate, request), grants: getPermissions(delegate).length }
    },
  },
]
