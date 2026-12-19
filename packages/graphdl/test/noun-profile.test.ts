import { describe, expect, it } from 'vitest'
import { Graph, getReferencingEntities, validateGraph } from '../src/index.js'

const options = { profile: 'noun@1' } as const

describe('Graph noun@1 profile', () => {
  it('separates required, indexed and unique without changing legacy callers', () => {
    const input = {
      Article: {
        title: 'string!',
        slug: 'string!##',
        tag: 'string?#',
        author: '->Author!',
        editor: '->Author##',
      },
      Author: {},
    }
    const fields = Graph(input, options).entities.get('Article')!.fields
    expect(fields.get('title')!.isRequired).toBe(true)
    expect(fields.get('title')!.isUnique).toBeFalsy()
    expect(fields.get('slug')).toMatchObject({ isRequired: true, isIndexed: true, isUnique: true })
    expect(fields.get('tag')).toMatchObject({ isOptional: true, isIndexed: true })
    expect(fields.get('author')!.isRequired).toBe(true)
    expect(fields.get('author')!.isUnique).toBeFalsy()
    expect(fields.get('editor')).toMatchObject({ isIndexed: true, isUnique: true })
    expect(fields.get('editor')!.isRequired).toBeFalsy()
    const legacy = Graph(input).entities.get('Article')!.fields
    expect(legacy.get('title')!.isUnique).toBe(true)
    expect(legacy.get('author')!.isUnique).toBe(true)
    expect(legacy.get('editor')!.isUnique).toBeFalsy()
  })

  it('preserves choices, links and directives in the same declaration', () => {
    const Article = {
      $type: 'Noun',
      $ui: { kanban: 'status' },
      $lifecycle: { initial: 'Open' },
      title: 'string!',
      status: 'Open | In review | Closed',
      stage: 'First|Last',
      reviewer: '-> Editor',
      submittedBy: { ref: 'Editor', required: true },
      coauthors: { ref: 'Editor', array: true },
      dueOn: 'Date',
    }
    const graph = Graph({ Article, Editor: { name: 'Text' } }, options)
    const doc = graph.entities.get('Article')!
    expect(doc.fields.size).toBe(7)
    expect(doc.$type).toBe('Noun')
    expect(doc.directives).toEqual({ $ui: Article.$ui, $lifecycle: Article.$lifecycle })
    expect(doc.fields.get('status')).toMatchObject({
      type: 'enum',
      enumValues: ['Open', 'In review', 'Closed'],
      isRelation: false,
    })
    expect(doc.fields.get('stage')!.enumValues).toEqual(['First', 'Last'])
    expect(doc.fields.get('submittedBy')).toEqual({
      ...doc.fields.get('reviewer'),
      name: 'submittedBy',
      isRequired: true,
    })
    expect(doc.fields.get('coauthors')).toMatchObject({ relatedType: 'Editor', isArray: true })
    expect(getReferencingEntities(graph, 'Editor')).toHaveLength(3)
    expect(doc.fields.get('dueOn')).toMatchObject({ type: 'date', isRelation: false })
    expect(validateGraph(graph).valid).toBe(true)
  })

  it('preserves exact reference identity and reports missing targets', () => {
    const graph = Graph({ Note: { by: { ref: 'catalog.example/Editor' } }, Editor: {} }, options)
    expect(graph.entities.get('Note')!.fields.get('by')!.relatedType).toBe('catalog.example/Editor')
    expect(validateGraph(graph).errors).toContainEqual(
      expect.objectContaining({ code: 'UNKNOWN_RELATION_TARGET', entity: 'Note', field: 'by' })
    )
  })

  it('keeps relationship unions, named enums and literal defaults distinct', () => {
    const input = { Note: { by: '->Team|User', kind: 'enum<Label>', text: 'string = "a|b"' } }
    const fields = Graph(input, options).entities.get('Note')!.fields
    expect(fields.get('by')!.unionTypes).toEqual(['Team', 'User'])
    expect(fields.get('kind')!.enumName).toBe('Label')
    expect(fields.get('text')!.default).toBe('a|b')
    expect(fields.get('text')!.enumValues).toBeUndefined()
    expect(
      Graph({ Note: { kind: 'A | B' } })
        .entities.get('Note')!
        .fields.get('kind')!.type
    ).toBe('A | B')
  })

  it('treats punctuation in inline choices literally and supports modifiers on named enums', () => {
    const fields = Graph(
      { Note: { state: 'Open | Closed! = "Closed!"', tag: 'A|B##', kind: 'enum<Label>!' } },
      options
    ).entities.get('Note')!.fields
    expect(fields.get('state')).toMatchObject({ enumValues: ['Open', 'Closed!'], default: 'Closed!' })
    expect(fields.get('state')!.isRequired).toBeFalsy()
    expect(fields.get('tag')!.enumValues).toEqual(['A', 'B##'])
    expect(fields.get('tag')!.isUnique).toBeFalsy()
    expect(fields.get('kind')).toMatchObject({ enumName: 'Label', isRequired: true })
  })

  it('requires the default of an inline enum to be one of its choices', () => {
    const graph = Graph({ Note: { state: 'Open | Closed = "Open"' } }, options)
    expect(graph.entities.get('Note')!.fields.get('state')!.default).toBe('Open')
    expect(() => Graph({ Note: { state: 'Open | Closed = Deleted' } }, options)).toThrow(
      'Note.state: default must match a declared choice'
    )
  })

  it('keeps legacy Graph calls valid as a map callback', () => {
    const input = { Note: { title: 'string!' } }
    const graphs = [input, input].map(Graph)
    expect(graphs.map((g) => g.entities.get('Note')!.fields.get('title')!.isUnique)).toEqual([
      true,
      true,
    ])
  })

  it.each(
    [
      { ref: '' },
      { ref: 'Editor', required: 'true' },
      { ref: 'Editor', extra: true },
      { ref: 'Editor', array: 1 },
      { typo: 'Editor' },
      null,
      [],
      ['Text', 'Date'],
      'Open | | Closed',
      'Open | Open',
    ].map((broken) => ({ broken }))
  )('rejects lossy input $broken at the field', ({ broken }) => {
    expect(() => Graph({ Note: { bad: broken } }, options)).toThrow('Note.bad')
  })

  it('refuses an unknown profile instead of applying the legacy grammar', () => {
    // @ts-expect-error exercise an untyped caller
    expect(() => Graph({ Note: { title: 'string!' } }, { profile: 'noun@2' })).toThrow('profile')
  })
})
