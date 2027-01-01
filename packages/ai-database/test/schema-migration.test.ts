/**
 * Tests for schema migration executor
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import {
  defineMigration,
  runMigrations,
  getPendingMigrations,
  rollbackLastMigration,
  type Migration,
  type MigrationOperation,
} from '../src/schema/migration.js'
import { getSchemaVersion } from '../src/schema/version.js'
import { createRDBAdapter } from '../src/rdb-provider-adapter.js'
import { InMemoryRDB } from './utils/in-memory-rdb.js'

describe('Schema Migration', () => {
  let provider: ReturnType<typeof createMemoryProvider>

  beforeEach(() => {
    provider = createMemoryProvider()
  })

  describe('defineMigration', () => {
    it('creates a valid migration definition', () => {
      const migration = defineMigration({
        version: 1,
        description: 'Initial schema',
        up: [],
        down: [],
      })

      expect(migration.version).toBe(1)
      expect(migration.description).toBe('Initial schema')
      expect(migration.up).toEqual([])
      expect(migration.down).toEqual([])
    })

    it('validates version must be positive', () => {
      expect(() =>
        defineMigration({
          version: 0,
          description: 'Invalid',
          up: [],
          down: [],
        })
      ).toThrow('positive number')
    })

    it('validates version must be a number', () => {
      expect(() =>
        defineMigration({
          version: 'one' as any,
          description: 'Invalid',
          up: [],
          down: [],
        })
      ).toThrow('positive number')
    })

    it('validates description is required', () => {
      expect(() =>
        defineMigration({
          version: 1,
          description: '',
          up: [],
          down: [],
        })
      ).toThrow('description')
    })

    it('validates up operations array is required', () => {
      expect(() =>
        defineMigration({
          version: 1,
          description: 'Test',
          up: null as any,
          down: [],
        })
      ).toThrow("'up'")
    })

    it('validates down operations array is required', () => {
      expect(() =>
        defineMigration({
          version: 1,
          description: 'Test',
          up: [],
          down: null as any,
        })
      ).toThrow("'down'")
    })
  })

  describe('runMigrations', () => {
    it('runs pending migrations in order', async () => {
      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Add User entity',
          up: [{ type: 'addEntity', entityName: 'User' }],
          down: [{ type: 'removeEntity', entityName: 'User' }],
        }),
        defineMigration({
          version: 2,
          description: 'Add email field to User',
          up: [
            {
              type: 'addField',
              entityName: 'User',
              fieldName: 'email',
              fieldType: 'string',
              defaultValue: '',
            },
          ],
          down: [{ type: 'removeField', entityName: 'User', fieldName: 'email' }],
        }),
      ]

      const result = await runMigrations(provider, migrations)

      expect(result.migrationsRun).toBe(true)
      expect(result.fromVersion).toBeNull()
      expect(result.toVersion).toBe(2)
      expect(result.appliedMigrations).toEqual([1, 2])
      expect(result.errors).toHaveLength(0)

      const version = await getSchemaVersion(provider)
      expect(version?.version).toBe(2)
    })

    it('skips already applied migrations', async () => {
      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'v1',
          up: [],
          down: [],
        }),
        defineMigration({
          version: 2,
          description: 'v2',
          up: [],
          down: [],
        }),
      ]

      // Run migrations first time
      await runMigrations(provider, migrations)

      // Run again
      const result = await runMigrations(provider, migrations)

      expect(result.migrationsRun).toBe(false)
      expect(result.fromVersion).toBe(2)
      expect(result.toVersion).toBe(2)
      expect(result.appliedMigrations).toHaveLength(0)
    })

    it('runs only new migrations', async () => {
      const initialMigrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'v1',
          up: [],
          down: [],
        }),
      ]

      await runMigrations(provider, initialMigrations)

      const allMigrations: Migration[] = [
        ...initialMigrations,
        defineMigration({
          version: 2,
          description: 'v2',
          up: [],
          down: [],
        }),
      ]

      const result = await runMigrations(provider, allMigrations)

      expect(result.migrationsRun).toBe(true)
      expect(result.fromVersion).toBe(1)
      expect(result.toVersion).toBe(2)
      expect(result.appliedMigrations).toEqual([2])
    })

    it('validates sequential version numbers', async () => {
      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'v1',
          up: [],
          down: [],
        }),
        defineMigration({
          version: 3, // Skipped version 2
          description: 'v3',
          up: [],
          down: [],
        }),
      ]

      await expect(runMigrations(provider, migrations)).rejects.toThrow('sequential')
    })

    it('migrates to specific target version', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
        defineMigration({ version: 2, description: 'v2', up: [], down: [] }),
        defineMigration({ version: 3, description: 'v3', up: [], down: [] }),
      ]

      const result = await runMigrations(provider, migrations, 2)

      expect(result.toVersion).toBe(2)
      expect(result.appliedMigrations).toEqual([1, 2])

      const version = await getSchemaVersion(provider)
      expect(version?.version).toBe(2)
    })

    it('executes addField operation with default value', async () => {
      // Create a user first
      await provider.create('User', 'user1', { name: 'John' })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Add email field',
          up: [
            {
              type: 'addField',
              entityName: 'User',
              fieldName: 'email',
              fieldType: 'string',
              defaultValue: 'noemail@example.com',
            },
          ],
          down: [{ type: 'removeField', entityName: 'User', fieldName: 'email' }],
        }),
      ]

      await runMigrations(provider, migrations)

      const user = await provider.get('User', 'user1')
      expect(user?.['email']).toBe('noemail@example.com')
    })

    it('executes renameField operation', async () => {
      await provider.create('User', 'user1', { userName: 'john_doe' })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Rename userName to displayName',
          up: [
            {
              type: 'renameField',
              entityName: 'User',
              oldFieldName: 'userName',
              newFieldName: 'displayName',
            },
          ],
          down: [
            {
              type: 'renameField',
              entityName: 'User',
              oldFieldName: 'displayName',
              newFieldName: 'userName',
            },
          ],
        }),
      ]

      await runMigrations(provider, migrations)

      const user = await provider.get('User', 'user1')
      expect(user?.['displayName']).toBe('john_doe')
      expect(user).not.toHaveProperty('userName')
    })

    it('executes changeType operation with transform', async () => {
      await provider.create('User', 'user1', { age: '25' })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Change age from string to number',
          up: [
            {
              type: 'changeType',
              entityName: 'User',
              fieldName: 'age',
              newType: 'number',
              transform: (val) => parseInt(val as string, 10),
            },
          ],
          down: [
            {
              type: 'changeType',
              entityName: 'User',
              fieldName: 'age',
              newType: 'string',
              transform: (val) => String(val),
            },
          ],
        }),
      ]

      await runMigrations(provider, migrations)

      const user = await provider.get('User', 'user1')
      expect(user?.['age']).toBe(25)
      expect(typeof user?.['age']).toBe('number')
    })

    it('executes transformData operation', async () => {
      await provider.create('User', 'user1', { firstName: 'John', lastName: 'Doe' })
      await provider.create('User', 'user2', { firstName: 'Jane', lastName: 'Smith' })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Add fullName field',
          up: [
            {
              type: 'transformData',
              entityName: 'User',
              transform: (entity) => ({
                ...entity,
                fullName: `${entity['firstName']} ${entity['lastName']}`,
              }),
            },
          ],
          down: [
            {
              type: 'removeField',
              entityName: 'User',
              fieldName: 'fullName',
            },
          ],
        }),
      ]

      await runMigrations(provider, migrations)

      const user1 = await provider.get('User', 'user1')
      const user2 = await provider.get('User', 'user2')
      expect(user1?.['fullName']).toBe('John Doe')
      expect(user2?.['fullName']).toBe('Jane Smith')
    })

    it('executes transformData with filter', async () => {
      await provider.create('User', 'admin', { name: 'Admin', isAdmin: true })
      await provider.create('User', 'user1', { name: 'User', isAdmin: false })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Add adminBadge to admins only',
          up: [
            {
              type: 'transformData',
              entityName: 'User',
              filter: (entity) => entity['isAdmin'] === true,
              transform: (entity) => ({
                ...entity,
                adminBadge: 'ADMIN',
              }),
            },
          ],
          down: [],
        }),
      ]

      await runMigrations(provider, migrations)

      const admin = await provider.get('User', 'admin')
      const user = await provider.get('User', 'user1')
      expect(admin?.['adminBadge']).toBe('ADMIN')
      expect(user?.['adminBadge']).toBeUndefined()
    })

    it('executes removeEntity with deleteData', async () => {
      await provider.create('TempData', 'temp1', { value: 1 })
      await provider.create('TempData', 'temp2', { value: 2 })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Remove TempData entity',
          up: [
            {
              type: 'removeEntity',
              entityName: 'TempData',
              deleteData: true,
            },
          ],
          down: [{ type: 'addEntity', entityName: 'TempData' }],
        }),
      ]

      await runMigrations(provider, migrations)

      const all = await provider.list('TempData')
      expect(all).toHaveLength(0)
    })
  })

  describe('rollback migrations', () => {
    it('rolls back to previous version', async () => {
      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'v1',
          up: [],
          down: [],
        }),
        defineMigration({
          version: 2,
          description: 'v2',
          up: [],
          down: [],
        }),
      ]

      await runMigrations(provider, migrations)
      const result = await runMigrations(provider, migrations, 1)

      expect(result.migrationsRun).toBe(true)
      expect(result.fromVersion).toBe(2)
      expect(result.toVersion).toBe(1)
      expect(result.appliedMigrations).toEqual([2])

      const version = await getSchemaVersion(provider)
      expect(version?.version).toBe(1)
    })

    it('executes down operations on rollback', async () => {
      await provider.create('User', 'user1', { name: 'John' })

      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'Add email field',
          up: [
            {
              type: 'addField',
              entityName: 'User',
              fieldName: 'email',
              fieldType: 'string',
              defaultValue: 'default@example.com',
            },
          ],
          down: [{ type: 'removeField', entityName: 'User', fieldName: 'email' }],
        }),
      ]

      await runMigrations(provider, migrations)
      let user = await provider.get('User', 'user1')
      expect(user?.['email']).toBe('default@example.com')

      await runMigrations(provider, migrations, 0)
      user = await provider.get('User', 'user1')
      expect(user).not.toHaveProperty('email')
    })
  })

  describe('getPendingMigrations', () => {
    it('returns all migrations when none applied', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
        defineMigration({ version: 2, description: 'v2', up: [], down: [] }),
      ]

      const pending = await getPendingMigrations(provider, migrations)

      expect(pending).toHaveLength(2)
      expect(pending.map((m) => m.version)).toEqual([1, 2])
    })

    it('returns only unapplied migrations', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
        defineMigration({ version: 2, description: 'v2', up: [], down: [] }),
        defineMigration({ version: 3, description: 'v3', up: [], down: [] }),
      ]

      await runMigrations(provider, migrations, 1)

      const pending = await getPendingMigrations(provider, migrations)

      expect(pending).toHaveLength(2)
      expect(pending.map((m) => m.version)).toEqual([2, 3])
    })

    it('returns empty array when all applied', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
      ]

      await runMigrations(provider, migrations)

      const pending = await getPendingMigrations(provider, migrations)

      expect(pending).toHaveLength(0)
    })
  })

  describe('rollbackLastMigration', () => {
    it('rolls back the most recent migration', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
        defineMigration({ version: 2, description: 'v2', up: [], down: [] }),
      ]

      await runMigrations(provider, migrations)
      const result = await rollbackLastMigration(provider, migrations)

      expect(result.migrationsRun).toBe(true)
      expect(result.toVersion).toBe(1)
    })

    it('does nothing when no migrations applied', async () => {
      const migrations: Migration[] = [
        defineMigration({ version: 1, description: 'v1', up: [], down: [] }),
      ]

      const result = await rollbackLastMigration(provider, migrations)

      expect(result.migrationsRun).toBe(false)
      expect(result.toVersion).toBe(0)
    })
  })

  describe('error handling', () => {
    it('stops on first error and reports it', async () => {
      const migrations: Migration[] = [
        defineMigration({
          version: 1,
          description: 'v1',
          up: [
            {
              type: 'transformData',
              entityName: 'User',
              transform: () => {
                throw new Error('Transform failed')
              },
            },
          ],
          down: [],
        }),
      ]

      // Create a user so transform gets called
      await provider.create('User', 'user1', { name: 'John' })

      const result = await runMigrations(provider, migrations)

      expect(result.errors).toHaveLength(1)
      expect(result.errors[0]!.version).toBe(1)
      expect(result.errors[0]!.error.message).toContain('Transform failed')
    })
  })
})

describe('a migration step that would lose data', () => {
  const rename = (oldFieldName: string, newFieldName: string) =>
    ({ type: 'renameField', entityName: 'User', oldFieldName, newFieldName } as const)
  const steps: Array<[string, MigrationOperation, RegExp]> = [
    ['a rename to the same name', rename('name', 'name'), /old and the new name are both name/],
    ['a rename to $id', rename('name', '$id'), /provider sets \$id/],
    ['a rename to createdAt', rename('name', 'createdAt'), /provider sets createdAt/],
    ['a rename of $id', rename('$id', 'slug'), /\$id cannot be renamed/],
    ['a rename of createdAt', rename('createdAt', 'born'), /createdAt cannot be renamed/],
    ['a rename of updatedAt', rename('updatedAt', 'seen'), /updatedAt cannot be renamed/],
    [
      'the removal of createdAt',
      { type: 'removeField', entityName: 'User', fieldName: 'createdAt' },
      /createdAt cannot be removed/,
    ],
    [
      'the removal of updatedAt',
      { type: 'removeField', entityName: 'User', fieldName: 'updatedAt' },
      /updatedAt cannot be removed/,
    ],
    [
      'the removal of $type',
      { type: 'removeField', entityName: 'User', fieldName: '$type' },
      /\$type cannot be removed/,
    ],
    [
      'a new type for $id',
      { type: 'changeType', entityName: 'User', fieldName: '$id', newType: 'number' },
      /\$id cannot be changed/,
    ],
    [
      'an async transform of a field',
      {
        type: 'changeType',
        entityName: 'User',
        fieldName: 'name',
        newType: 'string',
        transform: async () => 'Bob',
      },
      /must not return a promise/,
    ],
    [
      'an async transform of a record',
      {
        type: 'transformData',
        entityName: 'User',
        transform: (async () => ({ name: 'Bob' })) as never,
      },
      /must not return a promise/,
    ],
  ]

  it.each(steps)('refuses %s and changes nothing', async (_, step, message) => {
    const provider = createMemoryProvider()
    const ann = await provider.create('User', 'ann', { name: 'Ann' })
    const add: MigrationOperation = {
      type: 'addField',
      entityName: 'User',
      fieldName: 'age',
      fieldType: 'number',
      defaultValue: 1,
    }
    // A transform is only known to be async once it runs
    const up = 'transform' in step ? [step, add] : [add, step]
    const result = await runMigrations(provider, [{ version: 1, description: 'd', up, down: [] }])
    expect(result).toMatchObject({ toVersion: 0, errors: [{ version: 1 }] })
    expect(result.errors[0]!.error.message).toMatch(message)
    expect(await provider.get('User', 'ann')).toEqual(ann)
  })

  it.each(['id', 'type', '_created_at', '_updated_at'])(
    'refuses a rename to %s only for the RDB adapter, which has its own value there',
    async (name) => {
      const migrations = [{ version: 1, description: 'd', up: [rename('name', name)], down: [] }]
      const rdb = createRDBAdapter(new InMemoryRDB())
      await rdb.create('User', 'ann', { name: 'Ann' })
      const { errors } = await runMigrations(rdb, migrations)
      expect(errors[0]?.error.message).toContain(`the provider sets ${name} itself`)
      expect(await rdb.get('User', 'ann')).toMatchObject({ name: 'Ann' })

      const memory = createMemoryProvider()
      await memory.create('User', 'ann', { name: 'Ann' })
      expect(await runMigrations(memory, migrations)).toMatchObject({ toVersion: 1, errors: [] })
      expect(await memory.get('User', 'ann')).toMatchObject({ [name]: 'Ann' })
    }
  )

  it('refuses it in a rollback, and does not mind it in a migration that ran before', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'ann', { name: 'Ann' })
    const same = [rename('name', 'name')]
    const migrations = [
      { version: 1, description: 'old', up: [], down: same },
      { version: 2, description: 'new', up: [], down: [] },
    ]
    await runMigrations(provider, migrations, 1)
    expect(await runMigrations(provider, migrations)).toMatchObject({ toVersion: 2, errors: [] })
    expect((await runMigrations(provider, migrations, 0)).errors).toMatchObject([{ version: 1 }])
    expect(await provider.get('User', 'ann')).toMatchObject({ name: 'Ann' })
  })
})

describe('Schema migration over a provider that ignores a removal', () => {
  const steps = {
    removeField: { type: 'removeField', entityName: 'User', fieldName: 'ssn' },
    renameField: {
      type: 'renameField',
      entityName: 'User',
      oldFieldName: 'ssn',
      newFieldName: 'taxId',
    },
    changeType: {
      type: 'changeType',
      entityName: 'User',
      fieldName: 'ssn',
      newType: 'string',
      transform: () => undefined,
    },
    transformData: {
      type: 'transformData',
      entityName: 'User',
      transform: (user: Record<string, unknown>) => ({ ...user, ssn: undefined }),
    },
  } as const

  /** Drops the values that `ignored` names, as a provider that sends JSON drops undefined */
  function open(ignored: (value: unknown, id: string) => boolean) {
    const provider = createMemoryProvider()
    const update = provider.update.bind(provider)
    provider.update = (type, id, data) =>
      update(
        type,
        id,
        Object.fromEntries(Object.entries(data).filter(([, value]) => !ignored(value, id)))
      )
    return provider
  }
  const migration = (step: keyof typeof steps) =>
    [{ version: 1, description: step, up: [steps[step]], down: [] }] as Migration[]

  it.each(Object.keys(steps) as Array<keyof typeof steps>)('%s leaves null', async (step) => {
    const provider = open((value) => value === undefined)
    await provider.create('User', 'ann', { ssn: 'secret', name: 'Ann' })
    expect(await runMigrations(provider, migration(step))).toMatchObject({ toVersion: 1 })
    expect(await provider.get('User', 'ann')).toMatchObject({ ssn: null, name: 'Ann' })
  })

  it.each(Object.keys(steps) as Array<keyof typeof steps>)(
    '%s fails, and can run again, if the value stays',
    async (step) => {
      let broken = true
      const provider = open(
        (value, id) => value === undefined || (broken && id === 'bob' && value === null)
      )
      await provider.create('User', 'ann', { ssn: 'secret 1' })
      await provider.create('User', 'bob', { ssn: 'secret 2' })
      const failed = await runMigrations(provider, migration(step))
      expect(failed).toMatchObject({ migrationsRun: false, toVersion: 0 })
      expect(failed.errors[0]!.error.message).toBe(
        'User/bob still has a value in ssn after its removal'
      )
      expect(await getSchemaVersion(provider)).toBeNull()

      broken = false
      expect(await runMigrations(provider, migration(step))).toMatchObject({ toVersion: 1 })
      for (const [id, value] of [
        ['ann', 'secret 1'],
        ['bob', 'secret 2'],
      ] as const) {
        const user = await provider.get('User', id)
        expect(user!['ssn']).toBeNull()
        if (step === 'renameField') expect(user!['taxId']).toBe(value)
      }
    }
  )
})
