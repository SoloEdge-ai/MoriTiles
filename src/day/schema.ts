import { z } from 'zod'
import { id } from '../model'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const duration = z.number().int().min(1).max(1440)
const task = { projectId: id, id }
const interval = { start: time, end: time }
const item = z.strictObject({
  ...task,
  estimate: duration.optional(),
  minSession: duration.optional(),
})
const busy = z.array(z.strictObject({ ...interval, label: z.string().trim().max(100).optional() })).max(200)
const locked = z.array(z.strictObject({ ...task, ...interval })).max(200)
export const planFields = {
  date: z.iso.date(),
  order: z.array(item).max(500),
  start: time.optional(),
  end: time.optional(),
  busy: busy.optional(),
  locked: locked.optional(),
}
export const planSchema = z.strictObject(planFields)
export const sessionSchema = z.strictObject({
  ...task,
  ...interval,
  locked: z.boolean().optional(),
  startedAt: z.iso.datetime().optional(),
  finishedAt: z.iso.datetime().optional(),
})
export const dayPlanSchema = z.strictObject({
  ...planFields,
  busy,
  locked,
  sessions: z.array(sessionSchema),
  unscheduled: z.array(
    z.strictObject({
      ...task,
      minutes: duration.nullable(),
      reason: z.enum(['estimate', 'availability', 'capacity', 'deadline', 'continuity']),
    }),
  ),
})

export type PlanInput = z.input<typeof planSchema>
export type DayPlan = z.infer<typeof dayPlanSchema>
export type Session = z.infer<typeof sessionSchema>
export type Busy = DayPlan['busy'][number]
export type Slot = DayPlan['locked'][number]
export type OrderItem = DayPlan['order'][number]
export type TaskRef = Pick<OrderItem, 'projectId' | 'id'>

const messages = {
  input: 'Invalid planning input',
  hours: 'Working hours require a start before the end',
  date: 'Select today or a future date',
  busy: 'Busy intervals require a start before the end',
  task: 'The selection contains a duplicate, unavailable or missing task',
  estimate: 'A locked session requires an estimate',
  locked: 'A locked session conflicts with availability, the deadline or the remaining work',
}

export class PlanError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code])
  }
}
