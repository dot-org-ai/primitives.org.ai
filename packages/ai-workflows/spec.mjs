import {
  CircularDependencyError,
  DependencyGraph,
  MissingDependencyError,
} from './src/dependency-graph.ts'

const steps = ['build', 'verify', 'publish']

export default [
  {
    id: 'release-dependencies',
    given: 'a release must build before verification and pass verification before publication',
    when: 'an operator adds a prerequisite to a release step',
    then: 'only forward dependencies are accepted and rejected changes leave the graph intact',
    domains: { prerequisite: [...steps, 'unknown'], step: steps },
    model: ({ prerequisite, step }) => {
      const distance = steps.indexOf(step) - steps.indexOf(prerequisite)
      const result = prerequisite === 'unknown' ? 'missing' : distance <= 0 ? 'cycle' : 'accepted'
      return {
        result,
        dependencies: [
          [],
          ['build'],
          result === 'accepted' && distance === 2 ? ['build', 'verify'] : ['verify'],
        ],
      }
    },
    observe: async ({ prerequisite, step }) => {
      const graph = new DependencyGraph()
      graph.addNode('build')
      graph.addNode('verify', { dependsOn: 'build' })
      graph.addNode('publish', { dependsOn: 'verify' })
      let result = 'accepted'
      try {
        graph.addEdge(prerequisite, step)
      } catch (error) {
        if (error instanceof CircularDependencyError) result = 'cycle'
        else if (error instanceof MissingDependencyError) result = 'missing'
        else throw error
      }
      return { result, dependencies: steps.map((id) => graph.getDependencies(id).sort()) }
    },
  },
]
