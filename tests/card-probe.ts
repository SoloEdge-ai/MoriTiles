import type { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import type { DisplayHosts } from '../src/display-hosts'
import { testing } from '../src/storage'
import type { Gesture } from '../src/card-geometry'

export type TestPage = BrowserWindow | CardProbe

// Always resolve the current frame: a cross-display commit changes its owner.
export class CardProbe {
  constructor(
    private hosts: DisplayHosts,
    readonly id: string,
  ) {
    if (!testing) throw Error('Expected a disposable workspace')
  }
  get owner() {
    return this.hosts.cards.get(this.id)!
  }
  private frame() {
    return this.owner.webContents.mainFrame.frames.find((frame) => frame.name === 'tile-' + this.id)
  }
  getChildWindows() {
    return this.owner.getChildWindows()
  }
  getBounds() {
    return this.hosts.anchor(this.id)!
  }
  webContents = {
    isLoading: () => this.owner.webContents.isLoading() || !this.frame(),
    executeJavaScript: async (code: string) => {
      const frame = this.frame()
      if (!frame) throw Error('Missing card frame: ' + this.id)
      return frame.executeJavaScript(code)
    },
  }
  async gesture(phase: Gesture['phase'], edge: Gesture['edge'], x: number, y: number) {
    const message = { id: this.id, phase, edge, x, y }
    await this.owner.webContents.executeJavaScript('window.mori.gesture(' + JSON.stringify(message) + ')')
    await delay(95)
  }
  async compact() {
    await this.gesture('start', 'se', 0, 0)
    await this.gesture('preview', 'se', -900, -900)
    if (!(await this.webContents.executeJavaScript('innerWidth===260 && innerHeight===130')))
      throw Error('Compact frame failed')
  }
  async reset() {
    await this.gesture('cancel', 'se', 0, 0)
  }
}

export const probes = (hosts: DisplayHosts) =>
  new Map([...hosts.cards.keys()].map((id) => [id, new CardProbe(hosts, id)]))
