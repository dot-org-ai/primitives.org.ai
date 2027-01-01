/** The JSON of an answer, or `undefined` if it has no content, as after a delete with status 204 */
export async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}
