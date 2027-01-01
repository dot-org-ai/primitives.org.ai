import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../../', import.meta.url)

/** Models that Workers AI no longer runs. A request to one fails. */
const gone = new Set(
  `
  2025-09-18 in https://developers.cloudflare.com/workers-ai/changelog/
  @hf/thebloke/zephyr-7b-beta-awq
  @hf/thebloke/mistral-7b-instruct-v0.1-awq
  @hf/thebloke/llama-2-13b-chat-awq
  @hf/thebloke/openhermes-2.5-mistral-7b-awq
  @hf/thebloke/neural-chat-7b-v3-1-awq
  @hf/thebloke/llamaguard-7b-awq
  @hf/thebloke/deepseek-coder-6.7b-base-awq
  @hf/thebloke/deepseek-coder-6.7b-instruct-awq
  @cf/deepseek-ai/deepseek-math-7b-instruct
  @cf/openchat/openchat-3.5-0106
  @cf/tiiuae/falcon-7b-instruct
  @cf/thebloke/discolm-german-7b-v1-awq
  @cf/qwen/qwen1.5-0.5b-chat
  @cf/qwen/qwen1.5-1.8b-chat
  @cf/qwen/qwen1.5-7b-chat-awq
  @cf/qwen/qwen1.5-14b-chat-awq
  @cf/tinyllama/tinyllama-1.1b-chat-v1.0
  @hf/nexusflow/starling-lm-7b-beta
  @cf/fblgit/una-cybertron-7b-v2-bf16

  https://developers.cloudflare.com/changelog/post/2026-05-08-planned-model-deprecations/
  @cf/moonshotai/kimi-k2.5
  @hf/meta-llama/meta-llama-3-8b-instruct
  @cf/meta/llama-3-8b-instruct
  @cf/meta/llama-3-8b-instruct-awq
  @cf/meta/llama-3.1-8b-instruct
  @cf/meta/llama-3.1-8b-instruct-awq
  @cf/meta/llama-3.1-70b-instruct
  @cf/meta/llama-2-7b-chat-int8
  @cf/meta/llama-2-7b-chat-fp16
  @cf/mistral/mistral-7b-instruct-v0.1
  @hf/mistral/mistral-7b-instruct-v0.2
  @hf/google/gemma-7b-it
  @cf/google/gemma-3-12b-it
  @hf/nousresearch/hermes-2-pro-mistral-7b
  @cf/microsoft/phi-2
  @cf/defog/sqlcoder-7b-2
  @cf/unum/uform-gen2-qwen-500m
  @cf/facebook/bart-large-cnn

  https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/
  @cf/deepseek-ai/deepseek-r1-distill-qwen-32b
  @cf/nvidia/nemotron-3-120b-a12b
  @cf/deepseek-ai/deepseek-v4-pro-0813
  @cf/deepseek-ai/deepseek-v4-flash-0731
  @cf/qwen/qwq-32b
  @cf/qwen/qwen3-30b-a3b-fp8
  @cf/moonshotai/kimi-k2.6
  @cf/moonshotai/kimi-k2.7-code
  @cf/zai-org/glm-5.2
  @cf/zai-org/glm-5.3-flash
  @cf/meta-llama/llama-2-7b-chat-hf-lora
  @cf/google/gemma-2b-it-lora
  @cf/google/gemma-7b-it-lora
  @cf/meta/llama-3.1-8b-instruct-fp8
  @cf/meta/llama-3.2-1b-instruct
  @cf/meta/llama-3.2-3b-instruct
  @cf/myshell-ai/melotts
  @cf/stabilityai/stable-diffusion-xl-base-1.0
  @cf/runwayml/stable-diffusion-v1-5-inpainting
  @cf/bytedance/stable-diffusion-xl-lightning
  @cf/lykon/dreamshaper-8-lcm
  @cf/openai/whisper-tiny-en
  @cf/llava-hf/llava-1.5-7b-hf
  @cf/google/embeddinggemma-300m

  In no notice, but not in the catalog on 2026-12-22: https://developers.cloudflare.com/workers-ai/models/
  @cf/meta/llama-3-70b-instruct
  @cf/meta/llama-3.1-8b-instruct-fast
  `.match(/@[ch]f\/\S+/g)
)

// The list of OpenRouter, which says what its hosts once called a model, and what was true before
const exempt = /(^|\/)CHANGELOG\.md$|^\.changeset\/|^\.beads\/|^packages\/language-models\/data\//

const goneIn = (text) =>
  (text.match(/@[ch]f\/[\w.-]+\/[\w.-]+/g) ?? [])
    .map((name) => name.replace(/\.+$/, ''))
    .filter((name) => gone.has(name))

test('no file names a model that Workers AI no longer runs', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
  const own = 'packages/config/test/workers-ai-law.test.mjs'
  const found = files
    .split('\0')
    .filter((file) =>
      /\.([cm]?[jt]sx?|mdx?|jsonc?|toml|ya?ml|html|sh|py|txt|astro|vue)$/.test(file)
    )
    .filter((file) => file !== own && !exempt.test(file) && existsSync(new URL(file, root)))
    .flatMap((file) =>
      goneIn(readFileSync(new URL(file, root), 'utf8')).map((name) => `${file}: ${name}`)
    )
  assert.deepEqual(found, [])
})

test('Git leaves out the config files that Vite writes and deletes at any time', () => {
  for (const name of ['vitest.config.ts', 'vitest.workers.config.mts', 'vite.config.js']) {
    const file = `packages/config/${name}.timestamp-1735689600000-0123456789abc.mjs`
    // Fails when no rule matches
    execFileSync('git', ['check-ignore', '--quiet', '--no-index', file], { cwd: root })
  }
})

test('a longer name is another model', () => {
  assert.deepEqual(goneIn("run('@cf/meta/llama-3-8b-instruct')"), ['@cf/meta/llama-3-8b-instruct'])
  assert.deepEqual(goneIn('Uses @cf/qwen/qwq-32b.'), ['@cf/qwen/qwq-32b'])
  assert.deepEqual(goneIn('@cf/mistral/mistral-7b-instruct-v0.2-lora'), [])
})
