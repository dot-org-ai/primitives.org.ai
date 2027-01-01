import { describe, expect, it } from 'vitest'
import {
  Graph,
  bindScalarTypes,
  buildDependencyGraph,
  getRelationshipFields,
  validateGraph,
} from '../src/index.js'

const types = {
  EmailAddress: { base: 'string' },
  VerifiedEmailAddress: { base: 'EmailAddress' },
}

describe('opt-in scalar type binding', () => {
  it('keeps scalar identity while exposing the primitive to storage and dependency consumers', () => {
    const source = Graph({
      Company: { email: 'VerifiedEmailAddress', owner: 'Person' },
      Person: { name: 'string' },
    })
    const bound = bindScalarTypes(source, {
      EmailAddress: { base: 'string', ensures: { format: 'email' } },
      VerifiedEmailAddress: { base: 'EmailAddress', ensures: { deliverable: true, maxAge: '30d' } },
    })
    expect(bound.entities.get('Company')?.fields.get('email')).toEqual({
      name: 'email',
      type: 'string',
      scalarType: 'VerifiedEmailAddress',
      isArray: false,
      isOptional: false,
      isRelation: false,
    })
    expect(getRelationshipFields(bound, 'Company').map((f) => f.name)).toEqual(['owner'])
    expect(buildDependencyGraph(bound).edges.map((e) => e.to)).toEqual(['Person'])
    expect(validateGraph(bound).valid).toBe(true)
    expect(getRelationshipFields(source, 'Company').map((f) => f.name)).toEqual(['email', 'owner'])
    expect(validateGraph(source).errors.map((e) => e.code)).toEqual(['UNKNOWN_RELATION_TARGET'])
    expect(bindScalarTypes(source, {})).toEqual(source)
  })

  it('preserves field modifiers, directives, URIs, and explicit references with the same target', () => {
    const graph = Graph({
      Company: {
        $type: 'https://example.org/Company',
        $index: ['main'],
        aliases: ['EmailAddress?'],
        main: 'VerifiedEmailAddress# = me@example.test',
        remote: '->EmailAddress',
        inverse: 'EmailAddress.source',
        opt: 'EmailAddress?',
        listed: 'list<EmailAddress>',
      },
    })
    const copy = structuredClone(graph)
    const bound = bindScalarTypes(graph, types)
    const fields = bound.entities.get('Company')!.fields
    expect(fields.get('aliases')).toMatchObject({
      scalarType: 'EmailAddress',
      isArray: true,
      isOptional: true,
    })
    expect(fields.get('main')).toMatchObject({
      type: 'string',
      scalarType: 'VerifiedEmailAddress',
      isIndexed: true,
      default: 'me@example.test',
    })
    expect(fields.get('opt')).toMatchObject({ isRelation: false, isOptional: true })
    for (const name of ['remote', 'inverse', 'listed'])
      expect(fields.get(name)).toEqual(copy.entities.get('Company')!.fields.get(name))
    expect(bound.typeUris).toEqual(copy.typeUris)
    expect(bound.entities.get('Company')?.directives).toEqual(
      copy.entities.get('Company')?.directives
    )
    expect(graph).toEqual(copy)
    expect(bindScalarTypes(bound, types)).toEqual(bound)
  })

  it('rejects an ambiguous Noun, cyclic or missing bases and invalid scalar names', () => {
    const graph = Graph({
      Company: { email: 'VerifiedEmailAddress' },
      EmailAddress: { address: 'string' },
    })
    expect(() => bindScalarTypes(graph, types)).toThrow(/Ambiguous.*EmailAddress/)
    const fields = Graph({ Contact: { address: 'Address' } })
    expect(() =>
      bindScalarTypes(fields, { Address: { base: 'Other' }, Other: { base: 'Address' } })
    ).toThrow(/cyclic/)
    expect(() => bindScalarTypes(fields, { Address: { base: 'Missing' } })).toThrow(/Missing/)
    for (const name of ['string', 'String', 'A.B', 'A?', 'Text', 'lower', '']) {
      expect(() => bindScalarTypes(fields, { [name]: { base: 'string' } })).toThrow(/scalar name/)
    }
    for (const base of ['list', 'ref', 'array', 'map', 'object', 'struct', 'enum', 'json']) {
      expect(() => bindScalarTypes(fields, { Address: { base } })).toThrow(/scalar base/)
    }
  })

  it('resolves a base spelled with a type alias like the field grammar does', () => {
    const graph = bindScalarTypes(Graph({ User: { optIn: 'Consent' } }), {
      Consent: { base: 'bool' },
    })
    expect(graph.entities.get('User')?.fields.get('optIn')).toMatchObject({
      type: 'boolean',
      scalarType: 'Consent',
    })
  })

  it('can rebind a graph to a revised catalog without freezing the old primitive', () => {
    const raw = Graph({ Payment: { amount: 'Amount' } })
    const bound = bindScalarTypes(raw, { Amount: { base: 'string' } })
    const revised = bindScalarTypes(bound, { Amount: { base: 'int' } })
    expect(revised.entities.get('Payment')?.fields.get('amount')).toMatchObject({
      scalarType: 'Amount',
      type: 'int',
    })
    expect(bindScalarTypes(bound, {})).toEqual(raw)
  })
})
