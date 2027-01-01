/** A small website for the web tools. It answers every request that leaves the Worker. */
export const SITE_URL = 'http://site.localhost'

const page = `<html>
  <head><title>Example page</title><style>.hidden {}</style></head>
  <body>
    <h1>Welcome</h1><script>track()</script>
    <a href="https://a.example/">A</a> <a href="https://b.example/">B</a> <a href="https://a.example/">A again</a>
  </body>
</html>`

export async function site(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.origin !== SITE_URL) throw new Error(`This suite is offline: ${url.origin}`)

  const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })
  if (url.pathname === '/page') return html(page)
  if (url.pathname === '/long') return html(`<body>${'word '.repeat(3000)}</body>`)
  if (url.pathname !== '/echo') return new Response('Not here', { status: 404 })
  return Response.json({
    method: request.method,
    headers: Object.fromEntries(request.headers),
    body: await request.text(),
  })
}
