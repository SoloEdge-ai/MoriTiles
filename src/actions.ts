import type { z } from 'zod'
import type { DayPlan, PlanInput } from './day/plan'
import type { workSchema } from './day/work'
import type { EditorTarget, Settings, projectSchema, taskSchema, widgetSchema, undoSchema } from './model'

export type TaskPatch = z.input<typeof taskSchema>
export type WidgetPatch = z.input<typeof widgetSchema>
type Payloads = {
  edit: { id: string; target: EditorTarget }
  photoEditor: { cardId: string }
  settings: Partial<Settings>
  startup: boolean
  project: z.input<typeof projectSchema>
  task: TaskPatch
  plan: PlanInput & { expectedVersion: number; preview: DayPlan }
  session: z.input<typeof workSchema>
  reference: { url: string }
  widget: WidgetPatch
  undo: z.input<typeof undoSchema>
}
type SimpleAction =
  'today' | 'demo' | 'backup' | 'folder' | 'hub' | 'summon' | 'quit' | 'check' | 'stage' | 'install'
type ActionArgs =
  [name: SimpleAction] | { [K in keyof Payloads]: [name: K, payload: Payloads[K]] }[keyof Payloads]
export type Action<Result = boolean> = (...args: ActionArgs) => Promise<Result>
