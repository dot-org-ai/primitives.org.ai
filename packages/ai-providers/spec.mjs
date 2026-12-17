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
  {
    id: 'failed-embedding-batch',
    given: 'three documents and a binding that may reject one with a provider error',
    when: 'the documents are embedded together',
    then: 'the caller gets a complete batch or the provider failure without a partial success',
    domains: { rejected: [null, 'offer', 'terms', 'receipt'], status: [429, 503] },
    model: ({ rejected, status }) =>
      rejected === null ? { status: 200, vectors: [[1], [2], [3]] } : { status, vectors: null },
    observe: async ({ rejected, status }) => {
      const values = ['offer', 'terms', 'receipt']
      const failure = Object.assign(Error('provider unavailable'), { status })
      const binding = {
        async run(_, { text }) {
          if (text === rejected) throw failure
          return { data: [[values.indexOf(text) + 1]] }
        },
      }
      try {
        const provider = cloudflareEmbedding('index', {}, binding)
        const { embeddings } = await provider.doEmbed({ values })
        return { status: 200, vectors: embeddings }
      } catch (error) {
        if (error !== failure) throw error
        return { status: error.status, vectors: null }
      }
    },
  },
]
