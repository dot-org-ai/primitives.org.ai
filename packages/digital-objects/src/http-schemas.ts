import { z } from 'zod'

export const NounDefinitionSchema = z.object({
  name: z.string().min(1),
  singular: z.string().optional(),
  plural: z.string().optional(),
  description: z.string().optional(),
  schema: z.record(z.any()).optional(),
})

// Strict, so that a role that this version does not know is refused and not lost
const FrameSchema = z
  .object({
    subject: z.string(),
    object: z.string().optional(),
    recipient: z.string().optional(),
    source: z.string().optional(),
    destination: z.string().optional(),
    instrument: z.string().optional(),
    topic: z.string().optional(),
    cause: z.literal('Action').optional(),
    manner: z.array(z.string()).optional(),
  })
  .strict()

export const VerbDefinitionSchema = z.object({
  name: z.string().min(1),
  action: z.string().optional(),
  act: z.string().optional(),
  activity: z.string().optional(),
  event: z.string().optional(),
  reverseBy: z.string().optional(),
  reverseAt: z.string().optional(),
  reverseIn: z.string().optional(),
  inverse: z.string().optional(),
  description: z.string().optional(),
  frame: FrameSchema.optional(),
  source: z.enum(['verbs.org.ai', 'apqc', 'onet', 'domain']).optional(),
  canonical: z.boolean().optional(),
})

export const CreateThingSchema = z.object({
  noun: z.string().min(1),
  data: z.record(z.any()),
  id: z.string().min(1).optional(),
})

export const PutThingSchema = z.object({
  id: z.string().min(1),
  noun: z.string().min(1),
  data: z.record(z.any()),
})

export const UpdateThingSchema = z.object({
  data: z.record(z.any()),
  /** The fields to remove, because JSON drops a field that is `undefined` */
  remove: z.array(z.string()).optional(),
})

export const PerformActionSchema = z.object({
  verb: z.string().min(1),
  subject: z.string().optional(),
  object: z.string().optional(),
  data: z.any().optional(),
})

// Batch operation schemas
export const BatchCreateThingsSchema = z.object({
  noun: z.string().min(1),
  items: z.array(z.record(z.any())),
})

export const BatchUpdateThingsSchema = z.object({
  updates: z.array(
    UpdateThingSchema.extend({
      id: z.string().min(1),
    })
  ),
})

export const BatchDeleteThingsSchema = z.object({
  ids: z.array(z.string().min(1)),
})

export const BatchPerformActionsSchema = z.object({
  actions: z.array(
    z.object({
      verb: z.string().min(1),
      subject: z.string().optional(),
      object: z.string().optional(),
      data: z.any().optional(),
    })
  ),
})
