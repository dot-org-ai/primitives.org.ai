/**
 * Module transformation and export detection utilities
 */

/**
 * Transform module code to work in sandbox
 * Converts ES module exports to CommonJS-style for the sandbox
 */
export function transformModuleCode(moduleCode: string): string {
  let code = moduleCode

  // Transform: export const foo = ... -> const foo = ...; exports.foo = foo;
  code = code.replace(/export\s+(const|let|var)\s+(\w+)\s*=/g, '$1 $2 = exports.$2 =')

  // Transform: export function foo(...) -> function foo(...) exports.foo = foo;
  // Also handles async generators: export async function* foo
  code = code.replace(/export\s+(async\s+)?function(\*?)\s+(\w+)/g, '$1function$2 $3')
  // Add exports for functions after their definition
  const funcNames = [...moduleCode.matchAll(/export\s+(?:async\s+)?function\*?\s+(\w+)/g)]
  for (const [, name] of funcNames) {
    code += `\nexports.${name} = ${name};`
  }

  // Transform: export class Foo -> class Foo; exports.Foo = Foo;
  code = code.replace(/export\s+class\s+(\w+)/g, 'class $1')
  const classNames = [...moduleCode.matchAll(/export\s+class\s+(\w+)/g)]
  for (const [, name] of classNames) {
    code += `\nexports.${name} = ${name};`
  }

  return code
}

/** Where a static `import` can start: at the start of a line or statement */
const IMPORT_START = /(?<=^|[;\n])[ \t]*import(?=\s)/gm
/** What ends the names of a static import: its specifier. The other signs cannot be in the names. */
const NAMES_END = /['"`;]/g
const SPECIFIER = /['"][^'"\n]+['"][ \t]*;?/y

/**
 * The static `import` declarations at the start of a line or statement: default, named, namespace and
 * side-effect imports, possibly spanning lines, up to and including their `;`. Dynamic `import()` and
 * `import.meta` are none (no `from` clause, no quoted specifier directly after the keyword).
 *
 * Each part of the code is read once, also if many lines start with `import` and have no specifier.
 */
function* staticImports(code: string): Generator<{ start: number; end: number }> {
  let names = -1
  /** The end of the names, without the blanks after them */
  let namesEnd = 0
  let hasFrom = false
  /** The end of the declaration, or 0 if no specifier follows the names */
  let end = 0
  IMPORT_START.lastIndex = 0
  for (let match = IMPORT_START.exec(code); match; match = IMPORT_START.exec(code)) {
    const start = match.index
    const from = IMPORT_START.lastIndex
    if (names < from) {
      NAMES_END.lastIndex = from
      const found = NAMES_END.exec(code)
      if (!found) return
      names = found.index
      namesEnd = names
      while (/\s/.test(code[namesEnd - 1]!)) namesEnd--
      hasFrom = /(?<!\w)from$/.test(code.slice(Math.max(0, namesEnd - 5), namesEnd))
      SPECIFIER.lastIndex = names
      end = SPECIFIER.test(code) ? SPECIFIER.lastIndex : 0
    }
    if (!end || !(namesEnd <= from || (hasFrom && namesEnd - 'from'.length > from))) continue
    yield { start, end }
    IMPORT_START.lastIndex = end
  }
}

/** A module with its static imports separated from the rest of its code */
export interface HoistedImports {
  /** The import declarations, in source order, one statement each */
  imports: string[]
  /** The module without them (blank lines where they were, so line numbers hold) */
  code: string
}

/**
 * Lift the static `import` declarations out of a module.
 *
 * User `module` and `script` code is embedded inside blocks of the generated
 * worker (a `try` around the module, the async function around the script),
 * where an `import` declaration is a syntax error. Hoisting puts them at the
 * true top level of the worker module, where the loader (or the bundler)
 * resolves them, and leaves the rest of the code in place.
 */
export function hoistImports(code: string): HoistedImports {
  const imports: string[] = []
  let rest = ''
  let index = 0
  for (const { start, end } of staticImports(code)) {
    const statement = code.slice(start, end)
    imports.push(statement.trim().replace(/;$/, '') + ';')
    // Keep the line count so runtime error positions still point at the source
    rest += code.slice(index, start) + statement.replace(/[^\n]/g, '')
    index = end
  }
  return { imports, code: rest + code.slice(index) }
}
