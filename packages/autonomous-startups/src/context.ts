import type { LifecycleState } from './lifecycle.js'
import type { AutonomousStartup } from './startup.js'
import { validateStartup } from './validate.js'

/** Inspect a startup and its readiness without granting lifecycle transitions. */
export function startupContext<State extends LifecycleState>(definition: AutonomousStartup<State>) {
  const startup = Object.freeze({
    $id: definition.startup.$id,
    name: definition.name,
    state: definition.state,
    validate: () => validateStartup(definition),
  })
  return { id: 'autonomous-startups', members: { startup } } as const
}
