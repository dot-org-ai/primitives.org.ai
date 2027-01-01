---
'ai-props': minor
'ai-workflows': minor
---

Types only: the methods of `Service<PropsService>` and `Service<WorkflowService>` have results. Those with `unknown` in the result, such as `generate()` and `getState()`, gave `never`. A direct instance of the props service keeps its types.
