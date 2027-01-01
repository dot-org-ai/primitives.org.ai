// The startup's whole program. It is given { operation, input, limit } and answers { rows }.
// No key, identity, price or meter reaches it, and it has no network.
const remainder = (text) => [...text].reduce((r, c) => Number(String(r) + parseInt(c, 36)) % 97, 0)

export default {
  async fetch(request) {
    const { input } = await request.json()
    if (!/^[0-9A-Z]{18}[0-9]{2}$/.test(input.lei)) return Response.json({ rows: [] })
    const expected = String(98 - remainder(input.lei.slice(0, 18) + '00')).padStart(2, '0')
    const valid = remainder(input.lei) === 1
    return Response.json({ rows: [{ lei: input.lei, valid, ...(!valid && { expected }) }] })
  },
}
