import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  fits,
  INBOX,
  version,
  layoutSchema,
  localDay,
  overlaps,
  projectSchema,
  resolve,
  space,
  taskSchema,
  undoSchema,
  widgetSchema,
} from './model'
import type { Data, Monitor, Placement, Rect, Snapshot } from './model'
import { z } from 'zod'
import { duplicateReport, editTask, upgradeTasks } from './tasks'
import { work, workSchema, saveDay } from './day/work'
import { planFields, dayPlanSchema, previewPlan } from './day/plan'
import { agenda, carryOver } from './day/agenda'

export const planningFields = {
  ...planFields,
  expectedVersion: version,
  previewId: z.string().length(64).optional(),
}
const planningSchema = z.strictObject({ ...planningFields, preview: dayPlanSchema.optional() })
function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function requireState(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
type Row = { version: number; state: string; previous: string | null; undo: string | null }
type Heartbeat = { version: number; topology: string; at: number; boxes: string }
const writerTimeout = 5000

export class Workspace {
  readonly db: DatabaseSync
  readonly backups: string
  constructor(
    readonly directory: string,
    readonly screens: () => Monitor[] = () => this.savedDisplays(),
    readonly now = () => new Date(),
  ) {
    const data = join(directory, 'Data')
    mkdirSync(data, { recursive: true })
    this.backups = join(directory, 'Backups')
    const file = join(data, 'workspace.db')
    this.db = new DatabaseSync(file)
    try {
      this.initialize()
    } catch (error) {
      this.db.close()
      throw error
    }
  }
  private initialize() {
    this.db.exec(`PRAGMA busy_timeout=${writerTimeout}; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;`)
    const schema = () => Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
    requireState(schema() <= 2, 'A newer version of MoriTiles is required')
    if (schema() === 0) {
      this.atomic(() => {
        if (schema() !== 0) return
        if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get())
          throw new Error('Unknown database. Preserving the original file.')
        this.db.exec(`
          CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL,
            state TEXT NOT NULL CHECK(json_valid(state)), previous TEXT, undo TEXT);
          INSERT INTO workspace VALUES (1,0,'{"projects":[],"tasks":[],"widgets":[],"plans":[]}',NULL,NULL);
          CREATE TABLE live (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER, topology TEXT, at INTEGER, boxes TEXT);
          PRAGMA user_version=2;
        `)
      })
    }
    if (schema() === 1) {
      this.atomic(() => {
        if (schema() !== 1) return
        const row = this.row()
        const state = upgradeTasks(row.state)
        const previous = row.previous && upgradeTasks(row.previous)
        this.db
          .prepare('UPDATE workspace SET state=?, previous=?, version=version+1 WHERE id=1')
          .run(state, previous)
        this.db.exec('PRAGMA user_version=2')
      })
    }
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS displays (id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL)',
    )
    this.row()
  }
  // These replaceable samples share the main thread with Windows session
  // messages. Never queue behind a workspace edit for a live measurement.
  private sample(write: () => void) {
    this.db.exec('PRAGMA busy_timeout=0')
    try {
      write()
      return true
    } catch (error) {
      // The low byte carries the SQLite primary result, even for extended errors.
      const code = (error as { errcode?: number }).errcode
      const primary = code === undefined ? undefined : code & 0xff
      if (primary === 5 || primary === 6) return false // SQLITE_BUSY or SQLITE_LOCKED
      throw error
    } finally {
      this.db.exec(`PRAGMA busy_timeout=${writerTimeout}`)
    }
  }
  // Only the desktop measures screens. Refresh the saved display geometry
  // independently of the user's workspace revision and undo history.
  publishDisplays(displays: Monitor[]) {
    return this.sample(() =>
      this.db.prepare('INSERT OR REPLACE INTO displays VALUES(1,?)').run(JSON.stringify(displays)),
    )
  }
  private savedDisplays(): Monitor[] {
    const row = this.db.prepare('SELECT snapshot FROM displays WHERE id=1').get()
    return row ? JSON.parse(String(row.snapshot)) : []
  }
  private atomic<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = action()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  private row() {
    const row = this.db.prepare('SELECT * FROM workspace WHERE id=1').get() as Row | undefined
    requireState(row, 'Missing workspace')
    return row
  }
  private topology(displays: Monitor[]) {
    return createHash('sha256').update(JSON.stringify(displays)).digest('hex').slice(0, 24)
  }
  read(): Snapshot {
    const row = this.row(),
      data: Data = JSON.parse(row.state),
      date = localDay(this.now())
    const displays = this.screens(),
      topology = this.topology(displays)
    const pulse = this.db.prepare('SELECT * FROM live WHERE id=1').get() as Heartbeat | undefined
    const age = pulse ? Date.now() - pulse.at : Infinity
    const live =
      !!pulse && age >= 0 && age < 6000 && pulse.version === row.version && pulse.topology === topology
    const widgets = resolve(
      data.widgets.map(({ albumKey, ...card }) => card),
      displays,
    )
    if (pulse && live) {
      const boxes = new Map<string, Rect>(JSON.parse(pulse.boxes))
      for (const card of widgets)
        if (card.target && boxes.has(card.id)) {
          card.measured = boxes.get(card.id)!
          card.measuredAt = new Date(pulse.at).toISOString()
        }
    }
    const today = agenda(data.tasks, date, data.plans)
    return {
      ...data,
      projects: [{ id: INBOX, title: 'Inbox' }, ...data.projects],
      widgets,
      live,
      version: row.version,
      undoId: row.undo,
      topology,
      displays,
      date,
      today,
      carryOver: carryOver(data.tasks, date, today),
    }
  }
  photoBindings() {
    const { state, previous } = this.row()
    const current = new Map<string, string>()
    const retained = new Set<string>()
    for (const image of [state, previous]) {
      if (!image) continue
      const { widgets }: Data = JSON.parse(image)
      for (const card of widgets) {
        if (card.kind !== 'photos' || !card.albumKey) continue
        retained.add(card.albumKey)
        if (image === state) current.set(card.id, card.albumKey)
      }
    }
    return { current, retained }
  }
  report(version: number, topology: string, boxes: [string, Rect][]) {
    return this.sample(() =>
      this.db
        .prepare('INSERT OR REPLACE INTO live VALUES(1,?,?,?,?)')
        .run(version, topology, Date.now(), JSON.stringify(boxes)),
    )
  }
  disconnect() {
    return this.sample(() => this.db.exec('DELETE FROM live'))
  }
  private save(row: Row, data: Data, undo = false) {
    const state = JSON.stringify(data)
    if (row.state === state) return { version: row.version, undoId: row.undo }
    const undoId = undo ? null : randomUUID()
    this.db
      .prepare('UPDATE workspace SET version=version+1,state=?,previous=?,undo=? WHERE id=1')
      .run(state, undo ? null : row.state, undoId)
    return { version: row.version + 1, undoId }
  }
  private checked(expected?: number) {
    const row = this.row()
    requireState(
      expected === undefined || row.version === expected,
      'Conflict: read the current version and retry',
    )
    return row
  }
  private addCard(data: Data, displays: Monitor[], patch: ReturnType<typeof widgetSchema.parse>) {
    const card = data.widgets.find((c) => c.id === patch.id)
    if (patch.remove) {
      requireState(card && !card.locked, 'Card not found or locked')
      data.widgets.splice(data.widgets.indexOf(card), 1)
      return
    }
    const kind = patch.kind ?? card?.kind
    requireState(kind && (!card || kind === card.kind), 'Missing or conflicting widget kind')
    const projectId = kind === 'project' ? (patch.projectId ?? card?.projectId ?? patch.id) : undefined
    requireState(
      (!patch.projectId || kind === 'project') && (!card || projectId === card.projectId),
      'Invalid project reference',
    )
    if (card && patch.placement) {
      requireState(!card.locked, 'Unlock this card first')
      requireState(fits(patch.placement, displays), 'Out of bounds')
      if (fits(card.home, displays)) {
        card.home = patch.placement
        delete card.temporary
      } else card.temporary = patch.placement
    }
    requireState(projectId !== INBOX, 'Cannot pin Inbox as a project')
    const project = data.projects.find((p) => p.id === projectId)
    const name = patch.title ?? card?.title ?? project?.title ?? (kind === 'project' ? patch.id : '')
    if (projectId && !project) data.projects.push({ id: projectId, title: name })
    if (card) {
      card.title = name
      card.visible = patch.visible ?? card.visible
      card.locked = patch.locked ?? card.locked
      return
    }
    requireState(data.widgets.length < 100, 'The workspace is full')
    const used = resolve(data.widgets, displays).flatMap((c) => (c.target ? [c.target] : []))
    const [w, h] = {
      today: [362, 408],
      clock: [304, 144],
      weather: [336, 228],
      project: [336, 304],
      photos: [384, 270],
    }[kind]
    const home = patch.placement ?? space(displays, used, w, h)
    requireState(home && fits(home, displays), 'No space available on the requested displays')
    requireState(
      !used.some((p) => overlaps(p, home)) || patch.visible === false,
      'The new card overlaps another card',
    )
    const created: Data['widgets'][number] = {
      id: patch.id,
      kind,
      ...(kind === 'photos' ? { albumKey: randomUUID() } : {}),
      title: name,
      projectId,
      visible: patch.visible ?? true,
      locked: patch.locked ?? false,
      home,
    }
    data.widgets.push(created)
  }
  widget(input: unknown) {
    const patch = widgetSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(patch.expectedVersion),
        data: Data = JSON.parse(row.state)
      this.addCard(data, this.screens(), patch)
      return this.save(row, data)
    })
  }
  createProject(input: unknown) {
    const patch = projectSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(patch.expectedVersion)
      const data: Data = JSON.parse(row.state)
      requireState(
        patch.id !== INBOX && !data.projects.some((p) => p.id === patch.id),
        'Project already exists',
      )
      data.projects.push({ id: patch.id, title: patch.title })
      return this.save(row, data)
    })
  }
  task(input: unknown) {
    const p = taskSchema.parse(input)
    return this.atomic(() => {
      const row = this.row()
      const data: Data = JSON.parse(row.state)
      if (duplicateReport(data, p)) return { version: row.version, undoId: row.undo }
      requireState(
        p.expectedVersion === undefined || p.expectedVersion === row.version,
        'Conflict: read the current version and retry',
      )
      editTask(data, p, this.now())
      return this.save(row, data)
    })
  }
  plan(input: unknown) {
    const { preview, previewId, expectedVersion, ...selection } = planningSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(expectedVersion)
      const data: Data = JSON.parse(row.state)
      const previous = data.plans.find((p) => p.date === selection.date)
      const plan = dayPlanSchema.parse(previewPlan(data.tasks, selection, this.now(), previous))
      const token = digest([row.version, plan])
      const commit = !!(previewId || preview)
      if (commit) {
        requireState(
          token === (preview ? digest([row.version, preview]) : previewId),
          'Conflict: availability changed, preview again',
        )
        saveDay(data, plan)
      }
      const result = commit ? this.save(row, data) : { version: row.version, undoId: null }
      return { ...result, committed: commit, previewId: token, plan }
    })
  }
  session(input: unknown) {
    const p = workSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(p.expectedVersion)
      const data: Data = JSON.parse(row.state)
      work(data, p, this.now())
      return this.save(row, data)
    })
  }
  apply(input: unknown) {
    const p = layoutSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(p.expectedVersion),
        data: Data = JSON.parse(row.state)
      const displays = this.screens(),
        topology = this.topology(displays)
      if (p.commit)
        requireState(
          p.topology === topology && p.expectedVersion !== undefined,
          'Preview again: missing version or stale topology',
        )
      const before = resolve(data.widgets, displays)
      const positions = new Map<string, Placement>()
      for (const c of before) if (c.target) positions.set(c.id, c.target)
      const seen = new Set<string>()
      const changes = p.moves.map((m) => {
        const card = data.widgets.find((c) => c.id === m.id)
        requireState(
          card && card.visible && !card.locked && !seen.has(m.id),
          'Unknown, hidden, locked or repeated widget',
        )
        requireState(fits(m.placement, displays), 'Out of bounds')
        seen.add(m.id)
        const previous = positions.get(m.id) ?? null
        positions.set(m.id, m.placement)
        if (fits(card.home, displays)) {
          card.home = m.placement
          delete card.temporary
        } else card.temporary = m.placement
        return { id: m.id, before: previous, after: m.placement }
      })
      const after = resolve(data.widgets, displays)
      for (const { id, placement } of p.moves) {
        requireState(
          ![...positions].some(([key, val]) => key !== id && overlaps(val, placement)),
          'Cards would overlap',
        )
        const resolved = after.find((c) => c.id === id)?.target
        requireState(
          resolved && JSON.stringify(resolved) === JSON.stringify(placement),
          'Temporary placement conflict',
        )
      }
      const result = p.commit ? this.save(row, data) : { version: row.version, undoId: null }
      return { ...result, topology, changes, committed: p.commit }
    })
  }
  undo(input: unknown) {
    const p = undoSchema.parse(input)
    return this.atomic(() => {
      const row = this.checked(p.expectedVersion)
      requireState(row.undo === p.undoId && row.previous, 'The requested change is no longer the latest')
      return this.save(row, JSON.parse(row.previous), true)
    })
  }
  demo(zh: boolean) {
    return this.atomic(() => {
      const row = this.row(),
        d: Data = JSON.parse(row.state)
      requireState(
        !d.projects.length && !d.widgets.length && !d.tasks.length,
        'Demo requires an empty workspace',
      )
      const screens = this.screens()
      const today = localDay(this.now()),
        tomorrow = this.now()
      tomorrow.setDate(tomorrow.getDate() + 1)
      const cards = [
        ['today', 'today', ''],
        ['design', 'project', 'MoriTiles'],
        ['research', 'project', zh ? '用户调研' : 'User research'],
        ['clock', 'clock', ''],
      ]
      for (const [id, kind, title] of cards) {
        const used = resolve(d.widgets, screens).flatMap((c) => (c.target ? [c.target] : []))
        const pos =
          kind === 'today'
            ? space(screens, used, 362, 408)
            : kind === 'clock'
              ? space(screens, used, 304, 144)
              : space(screens, used, 336, 302)
        if (pos)
          this.addCard(
            d,
            screens,
            widgetSchema.parse({ id, kind, title: title || undefined, placement: pos }),
          )
        else if (kind === 'project') d.projects.push({ id, title })
      }
      const samples = zh
        ? ['选定桌面视觉风格', '验证多屏布局', '同步本周进度', '整理访谈笔记', '更新访谈提纲']
        : [
            'Choose the desktop style',
            'Test multiple displays',
            'Share weekly progress',
            'Organize interview notes',
            'Revise interview questions',
          ]
      samples.forEach((text, i) =>
        d.tasks.push({
          id: 'sample-' + i,
          projectId: i < 3 ? 'design' : 'research',
          text,
          status: i === 2 ? 'done' : 'todo',
          planned: [1, 4].includes(i) ? localDay(tomorrow) : today,
          due: i === 3 ? today : localDay(tomorrow),
          dueTime: i === 3 ? '14:00' : null,
        }),
      )
      return this.save(row, d)
    })
  }
  history() {
    return existsSync(this.backups)
      ? readdirSync(this.backups)
          .filter((s) => /^workspace-.*\.db$/.test(s))
          .sort()
          .reverse()
      : []
  }
  backup() {
    mkdirSync(this.backups, { recursive: true })
    const target = join(
      this.backups,
      'workspace-' + new Date().toISOString().replace(/:/g, '-') + '-' + randomUUID().slice(0, 6) + '.db',
    )
    this.db.prepare('VACUUM INTO ?').run(target)
    const copy = new DatabaseSync(target, { readOnly: true })
    try {
      requireState(
        copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
          !copy.prepare('PRAGMA foreign_key_check').get() &&
          copy.prepare('SELECT state FROM workspace WHERE id=1').get(),
        'Backup verification failed',
      )
    } finally {
      copy.close()
    }
    return target
  }
  close() {
    this.db.close()
  }
}
