# A buyer checks a return policy answer

[The consumer](check.mjs) runs entirely through public package imports. The agent
uses a deterministic worker dispatcher. A specialist answers a human step. The
buyer compares the answer with its 30-day policy, checks the cited source and
requires an independent editor for a correction.

Build from the repository root with Node 22 and pnpm 9. The command packs this
branch's `services-as-software` into a separate directory. The other packages
come from npm. The published service at 2.7.0 lacks `verifyDelivery`.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter services-as-software... exec tsc -p tsconfig.json
pnpm --filter services-as-software test
consumer="$(mktemp -d)"
(cd packages/services-as-software && pnpm pack --pack-destination "$consumer")
cp -f verification/method/check.mjs "$consumer/"
cd "$consumer"
printf '{"private":true,"type":"module"}\n' > package.json
npm install --ignore-scripts --no-audit --no-fund --save-exact \
  ./services-as-software-2.7.0.tgz business-as-code@2.7.0 digital-tools@2.7.0 \
  digital-workers@2.7.0 digital-tasks@2.7.0 human-in-the-loop@2.7.0 \
  ai-workflows@2.7.0 zod@3.25.76
node check.mjs
```

The replay can run offline after installation. Editing the agent's delivered
14-day answer fails. The editor's approval cannot rescue an incorrect draft or
carry over to revision 2. Missing evidence, reassignment and self-approval keep
the workflow in `submitted`. A verifier cannot edit the answer or invent a
signature for a subsequent check. Passing scores cannot replace a missing
answer. A check for unresolved requirements needs an explicit list, even
when it is empty. Only the current, independently approved correction
reaches `accepted`. The invocation itself stays `DELIVERED`.

This check trusts the host to authenticate the decision and evidence, issue
unique assignment and revision references, and store the current subject
transactionally. It exercises an in-process handle and simulated workers. It
does not test a restart, model provider, payment, or production identity.
