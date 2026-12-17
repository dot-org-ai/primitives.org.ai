import { cloudflareEmbedding } from './src/providers/cloudflare.ts'

export default [
  {
    id: 'workers-ai-embedding-order',
    given: 'a Workers AI binding that returns one vector per text',
    when: 'a batch is embedded using the selected model',
    then: 'each vector stays aligned with its input including repeated texts',
    domains: { model: ['embed-a', 'embed-b'], texts: [[], ['one'], ['two', 'one', 'two']] },
    model: ({ model, texts }) => ({
      models: texts.map(() => model),
      vectors: texts.map((text) => (text === 'one' ? [1, 0] : [0, 1])),
    }),
    observe: async ({ model, texts }) => {
      const models = []
      const binding = {
        async run(id, { text }) {
          models.push(id)
          return { data: [[Number(text === 'one'), Number(text === 'two')]] }
        },
      }
      const provider = cloudflareEmbedding(model, {}, binding)
      const { embeddings } = await provider.doEmbed({ values: texts })
      return { models, vectors: embeddings }
    },
  },
]
