import { fileURLToPath, URL } from 'node:url'
import ts from 'typescript'

// Compile all examples in one program. Each is an isolated virtual module next
// to the package spec so its imports resolve against the real package sources.
export function typeProbe(
  specUrl,
  examples,
  { rejectionCodes = [2322, 2345], compilerOptions } = {}
) {
  let results
  return (key) => {
    results ??= compile()
    if (!results.has(key)) throw new Error(`Unknown type probe: ${key}`)
    return results.get(key)
  }

  function compile() {
    const defaults = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      skipLibCheck: true,
    }
    const options = { ...(compilerOptions ?? defaults), noEmit: true, types: [] }
    const modules = new Map()
    const accepted = new Map()
    for (const [key, code] of Object.entries(examples)) {
      const file = fileURLToPath(new URL(`./type-probe-${modules.size}.ts`, specUrl))
      modules.set(file, { key, code: `export {}\n${code}` })
      accepted.set(key, true)
    }
    const host = ts.createCompilerHost(options)
    const readFile = host.readFile
    host.readFile = (file) => modules.get(file)?.code ?? readFile(file)
    const program = ts.createProgram([...modules.keys()], options, host)
    for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
      const probe = modules.get(diagnostic.file?.fileName)
      // Missing imports, broken source files and unexpected errors must never
      // pass as a successful negative example.
      if (!probe || !rejectionCodes.includes(diagnostic.code)) {
        throw new Error(ts.formatDiagnostics([diagnostic], host))
      }
      accepted.set(probe.key, false)
    }
    return accepted
  }
}
