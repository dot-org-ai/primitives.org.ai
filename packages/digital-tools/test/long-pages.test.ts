import { expect, it, vi } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { createS3Provider } from '../src/providers/storage/s3.js'
import { bodyOf, titleOf, withoutElements, withoutTags } from '../src/tools/html.js'

it.each<[string, (length: number) => string, (html: string) => unknown]>([
  ['tags without an end', (n) => '<'.repeat(n), withoutTags],
  ['titles without an end', (n) => '<title'.repeat(n / 6), titleOf],
  ['titles with one end', (n) => `${'<title'.repeat(n / 6)}>a`, titleOf],
  ['bodies without an end', (n) => '<body>'.repeat(n / 6), bodyOf],
  [
    'scripts without an end',
    (n) => '<script>'.repeat(n / 8),
    (html) => withoutElements(html, 'script'),
  ],
])('reads a page with %s in linear time', async (label, fill, read) => {
  await expectFast(label, 200_000, fill, read)
})

it('reads the parts of a page', () => {
  const html = '<Title a><title>b</TITLE><body c>d<script>e</script>f</body>g</body>h'
  expect(titleOf(html)).toBe('b')
  expect(bodyOf(html)).toBe('d<script>e</script>f</body>g')
  expect(withoutElements('a<SCRIPT b>c</script>d<script>e', 'script')).toBe('ad<script>e')
  expect(withoutTags('a<b>c<d')).toBe('a c<d')
  expect(titleOf('<title></title>') ?? bodyOf('<body>')).toBeUndefined()
})

it.each<[string, (length: number) => string]>([
  ['<Contents>', (n) => '<Contents>'.repeat(n / 10)],
  ['<Key>', (n) => `<Contents>${'<Key>'.repeat(n / 5)}</Contents>`],
  ['<CommonPrefixes>', (n) => '<CommonPrefixes>'.repeat(n / 16)],
  ['<Prefix>', (n) => `<CommonPrefixes>${'<Prefix></Prefix>'.repeat(n / 17)}`],
  ['<NextContinuationToken>', (n) => '<NextContinuationToken>'.repeat(n / 23)],
])('reads a list of S3 with many %s without an end in linear time', async (label, fill) => {
  const config = { accessKeyId: 'a', secretAccessKey: 'b', bucket: 'c', region: 'eu-west-1' }
  const provider = createS3Provider(config)
  await provider.initialize(config)
  const send = vi.spyOn(globalThis, 'fetch')
  try {
    await expectFast(label, 200_000, fill, async (xml) => {
      send.mockResolvedValueOnce(new Response(xml))
      expect((await provider.list()).items).toEqual([])
    })
  } finally {
    send.mockRestore()
  }
})
