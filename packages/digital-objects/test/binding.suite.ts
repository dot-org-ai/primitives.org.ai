/** One definition for several storages: each must keep its own records. */
import { expect, it } from 'vitest'
import { DO, type DOContext, type DOInstance, type DOStorage } from '../src/do.js'

/** Runs `work` with the storage of the object with this name, each time as a new storage object */
export type InObject = <R>(name: string, work: (storage: DOStorage) => R | Promise<R>) => Promise<R>

export function gate() {
  let open = () => {}
  const passed = new Promise<void>((resolve) => (open = resolve))
  return { passed, open }
}

const ids = (records: DOInstance[]) => records.map(({ $id }) => $id).sort()
const refused = /Note is bound to more than one storage.*what bind\(\) returns/

/** `wait` waits without a promise that one object makes and another settles, which Workers refuses */
export function keepsStoragesApart(
  open: () => InObject,
  wait: (isTrue: () => boolean) => Promise<void>
): void {
  it('keeps what bind() returned with its storage, while two overlap', async () => {
    const inObject = open()
    const Note = DO({ $type: 'Note', title: 'Title' })
    let step = 0
    await Promise.all([
      inObject('a', async (storage) => {
        const notes = Note.bind(storage)
        notes.create('a1', { title: 'of A' })
        step = 1
        await wait(() => step === 2)
        expect(notes.get('b1')).toBeNull()
        expect(notes.delete('b1')).toBe(false)
        notes.create('a2', {})
        notes.put('a1', { title: 'new' })
        expect(ids(notes.instances())).toEqual(['a1', 'a2'])
        step = 3
      }),
      inObject('b', async (storage) => {
        await wait(() => step === 1)
        const notes = Note.bind(storage)
        notes.create('b1', { title: 'of B' })
        step = 2
        await wait(() => step === 3)
        expect(ids(notes.instances())).toEqual(['b1'])
        expect(notes.get('b1')?.data).toMatchObject({ title: 'of B' })
      }),
    ])
  })

  it('refuses the shared definition once it has two storages, and writes nothing', async () => {
    const inObject = open()
    const Note = DO({ $type: 'Note', $version: 2, title: 'Title', shout: (t: unknown) => `${t}!` })
    await inObject('a', (storage) => {
      Note.bind(storage)
      Note.create('a1', {})
      expect(Note.get('a1')).not.toBeNull()
    })
    await inObject('b', async (storage) => {
      const notes = Note.bind(storage)
      const uses = [
        () => Note.create('x', {}),
        () => Note.put('x', {}),
        () => Note.get('a1'),
        () => Note.delete('a1'),
        () => Note.instances(),
      ]
      for (const use of uses) expect(use).toThrow(refused)
      await expect(Note.ready()).rejects.toThrow(refused)

      expect(notes.instances()).toEqual([])
      notes.create('b1', {})
      // What needs no storage still works
      expect(await Note.call('shout', 'a')).toBe('a!')
      expect(Note.fields['title']).toBeDefined()
      expect(Note.toJSON()).toMatchObject({ $type: 'Note' })
    })
    await inObject('a', (storage) => {
      expect(() => Note.create('a2', {})).toThrow(refused)
      expect(ids(Note.bind(storage).instances())).toEqual(['a1'])
    })
  })

  it('lets the shared definition go on when the only object restarts', async () => {
    const inObject = open()
    const Note = DO({ $type: 'Note', title: 'Title' })
    let first: DOStorage | undefined
    await inObject('a', (storage) => {
      first = storage
      Note.bind(storage)
      Note.create('a1', {})
    })
    await inObject('a', (storage) => {
      expect(storage).not.toBe(first)
      Note.bind(storage)
      Note.create('a2', {})
      expect(ids(Note.instances())).toEqual(['a1', 'a2'])
    })
  })

  it('keeps the $ of an async event handler with its storage', async () => {
    const inObject = open()
    let step = 0
    const Note = DO({
      $type: 'Note',
      onNoteCreated: async ({ $id }: DOInstance, $: DOContext) => {
        if ($id !== 'a1') return
        step = 1
        await wait(() => step === 2)
        $.create('a2', {})
        step = 3
      },
    })
    await Promise.all([
      inObject('a', async (storage) => {
        const notes = Note.bind(storage)
        notes.create('a1', {})
        await wait(() => step === 3)
        expect(ids(notes.instances())).toEqual(['a1', 'a2'])
      }),
      inObject('b', async (storage) => {
        await wait(() => step === 1)
        const notes = Note.bind(storage)
        step = 2
        await wait(() => step === 3)
        expect(notes.instances()).toEqual([])
      }),
    ])
  })
}
