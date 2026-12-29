import type { z } from 'zod'
import type { EditorTarget, Settings, projectSchema, taskSchema, widgetSchema, undoSchema } from './model'

export type TaskPatch = z.input<typeof taskSchema>
export type WidgetPatch = z.input<typeof widgetSchema>
type Payloads = {
  edit: EditorTarget
  settings: Partial<Settings>
  project: z.input<typeof projectSchema>
  task: TaskPatch
  widget: WidgetPatch
  undo: z.input<typeof undoSchema>
}
type SimpleAction = 'demo' | 'backup' | 'folder' | 'hub' | 'summon' | 'quit' | 'check' | 'stage' | 'install'
type ActionArgs =
  | [name: SimpleAction]
  | { [K in keyof Payloads]: [name: K, payload: Payloads[K]] }[keyof Payloads]
export type Action<Result = boolean> = (...args: ActionArgs) => Promise<Result>
