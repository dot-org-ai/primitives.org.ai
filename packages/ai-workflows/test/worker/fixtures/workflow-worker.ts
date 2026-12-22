import { WorkerEntrypoint } from 'cloudflare:workers'
import { TestWorkflow as Workflow, WorkflowServiceCore, type Env } from '../../../src/worker.js'
import { AllTiersFailed, CascadeTimeout } from '../../../src/worker/durable-step.js'

// Miniflare reports the errored terminal status but drops the exception and its history.
// Record the actual exception in local test storage and propagate it to the runtime.
export class TestWorkflow extends Workflow {
  override async run(...args: Parameters<Workflow['run']>) {
    try {
      return await super.run(...args)
    } catch (error) {
      if (error instanceof AllTiersFailed || error instanceof CascadeTimeout) {
        const { CASCADE_FAILURES } = this.env as Env & { CASCADE_FAILURES: KVNamespace }
        await CASCADE_FAILURES.put(
          args[0].instanceId,
          JSON.stringify({ ...error, name: error.name, message: error.message })
        )
      }
      throw error
    }
  }
}

// A service binding has its own connect() for TCP sockets, which hides the RPC
// method WorkflowService.connect(). Tests get the same object under another name.
export class WorkflowServiceHost extends WorkerEntrypoint {
  open() {
    return new WorkflowServiceCore()
  }
}
