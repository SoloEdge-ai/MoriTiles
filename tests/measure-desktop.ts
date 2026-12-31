import { app } from 'electron'
import type { DisplayHosts } from '../src/display-hosts'
import { probes } from './card-probe'
import { cpus } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { testing } from '../src/storage'
import type { Workspace } from '../src/workspace'

// Compare like-for-like renderers in an empty, disposable desktop. Never
// include a manager, live network, personal albums or an external MCP client.
export async function measure(hosts: DisplayHosts, ws: Workspace, sync: (force: boolean) => void) {
  if (!testing || process.platform !== 'win32' || ws.read().widgets.length)
    throw Error('Expected an empty test desktop')
  const cards = hosts.cards
  for (const count of [0, 1, 6, 12, 20]) {
    for (let index = cards.size; index < count; index++) {
      ws.widget({
        id: 'sample-' + index,
        kind: 'clock',
        placement: {
          displayId: 'test-0',
          x: (index % 5) * 310,
          y: Math.floor(index / 5) * 170,
          width: 300,
          height: 150,
        },
      })
    }
    sync(true)
    if (cards.size !== count) throw Error('Missing sample window')
    await wait(2500)
    for (const win of probes(hosts).values()) {
      if (win.owner.isVisible()) throw Error('Expected hidden windows')
      if (!(await win.webContents.executeJavaScript("!!document.querySelector('.widget')")))
        throw Error('Card not ready')
    }
    const start = app.getAppMetrics()
    if (start.filter((m) => m.type === 'Tab').length !== Number(count > 0))
      throw Error('Unexpected renderer count')
    const began = performance.now()
    let totalMiB = 0
    let current = start
    for (let i = 0; i < 5; i++) {
      await wait(1000)
      current = app.getAppMetrics()
      if (current.length !== start.length || current.some((m) => !start.some((s) => s.pid === m.pid)))
        throw Error('Processes changed during sampling')
      for (const m of current) {
        if (m.memory.privateBytes === undefined) throw Error('Missing private bytes')
        totalMiB += m.memory.privateBytes / 1024
      }
    }
    const seconds = (performance.now() - began) / 1000
    const cpuTime = (metrics: typeof start) =>
      metrics.reduce((sum, m) => sum + (m.cpu.cumulativeCPUUsage ?? NaN), 0)
    const cpu = (100 * (cpuTime(current) - cpuTime(start))) / seconds / cpus().length
    console.log(
      JSON.stringify({
        count,
        processes: current.length,
        renderers: current.filter((m) => m.type === 'Tab').length,
        privateMiB: +(totalMiB / 5).toFixed(1),
        cpuPercent: Number.isFinite(cpu) && cpu >= 0 ? +cpu.toFixed(2) : null,
      }),
    )
  }
}
