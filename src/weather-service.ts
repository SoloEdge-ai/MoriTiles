import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Lang } from './model'
import {
  citySchema,
  forecastSchema,
  RateLimit,
  type City,
  type WeatherRequest,
  type WeatherSource,
  type WeatherState,
} from './weather'

const stored = z.object({
  cards: z.array(z.object({ id: z.string(), city: citySchema, forecast: forecastSchema.optional() })),
  recent: z.array(citySchema),
})
const same = (a: City, b: City) =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.name === b.name

// City selections and weather readings never enter MCP snapshots or workspace undo.
export class WeatherService {
  private data: z.infer<typeof stored> = { cards: [], recent: [] }
  private active = new Map<string, AbortController>()
  private file: string
  constructor(
    dir: string,
    private source: WeatherSource,
  ) {
    this.file = join(dir, 'weather.json')
    if (existsSync(this.file)) {
      try {
        this.data = stored.parse(JSON.parse(readFileSync(this.file, 'utf8')))
      } catch {
        // A damaged cache must not prevent opening the workspace.
      }
    }
  }
  private save(data: typeof this.data) {
    writeFileSync(this.file + '.tmp', JSON.stringify(data), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.data = data
  }
  cancel(id: string) {
    this.active.get(id)?.abort()
    this.active.delete(id)
  }
  close() {
    for (const id of this.active.keys()) this.cancel(id)
  }
  retain(ids: Set<string>) {
    for (const id of this.active.keys()) if (!ids.has(id)) this.cancel(id)
    const cards = this.data.cards.filter((c) => ids.has(c.id))
    if (cards.length !== this.data.cards.length) this.save({ ...this.data, cards })
  }
  private read(id: string): WeatherState {
    const card = this.data.cards.find((c) => c.id === id)
    return { city: card?.city, forecast: card?.forecast, recent: this.data.recent }
  }
  async run(
    id: string,
    request: WeatherRequest,
    lang: Lang,
    confirm: () => Promise<boolean>,
  ): Promise<WeatherState> {
    if (request.action === 'read' || request.action === 'credit') return this.read(id)
    this.cancel(id)
    const controller = new AbortController()
    const { signal } = controller
    this.active.set(id, controller)
    let saving = false
    try {
      if (request.action === 'estimate' || request.action === 'search') {
        if (request.action === 'estimate' && (!(await confirm()) || signal.aborted)) return this.read(id)
        const results =
          request.action === 'search'
            ? await this.source.search(request.query, lang, signal)
            : [await this.source.estimate(lang, signal)]
        return signal.aborted ? this.read(id) : { ...this.read(id), results }
      }
      if (request.action === 'clear' || request.action === 'select') {
        const cards = this.data.cards.filter((c) => c.id !== id)
        let recent = this.data.recent
        if (request.action === 'select') {
          const { city } = request
          const forecast = this.data.cards.find((c) => same(c.city, city))?.forecast
          cards.push({ id, city, forecast })
          recent = [city, ...recent.filter((c) => !same(c, city))].slice(0, 5)
        }
        saving = true
        this.save({ cards, recent })
      }
      if (request.action === 'refresh' || request.action === 'select') {
        const { city, forecast: previous } = this.read(id)
        if (!city || (previous && Date.now() - previous.time < 15000)) return this.read(id)
        saving = false
        const forecast = await this.source.forecast(city, signal)
        if (!signal.aborted) {
          saving = true
          this.save({
            ...this.data,
            cards: this.data.cards.map((c) => (c.id === id ? { ...c, forecast } : c)),
          })
        }
      }
      return this.read(id)
    } catch (error) {
      if (signal.aborted) return this.read(id)
      return { ...this.read(id), error: saving ? 'save' : error instanceof RateLimit ? 'limit' : 'offline' }
    } finally {
      if (this.active.get(id) === controller) this.active.delete(id)
    }
  }
}
