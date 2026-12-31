import type { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Electron emits session-end for every window on confirmation, but does not
// emit it when Windows cancels the request (WM_ENDSESSION with wParam=FALSE).
const WM_ENDSESSION = 0x0016

export type SessionRecord = {
  outcome: 'canceled' | 'confirmed' | 'quit-during-query'
  at: string
  queries: number
  elapsedMs: number
  cleanupMs: number
  failures: number
}

export function recordSession(root: string, record: SessionRecord) {
  // One bounded, local record. Never include content, paths or exception text.
  writeFileSync(join(root, 'last-session.json'), JSON.stringify(record), { mode: 0o600 })
}

export class DesktopLifetime {
  private request?: { start: number; count: number }
  private closing = false
  private finished = false

  constructor(
    private cleanup: (() => void)[],
    private install: () => void,
    private record: (record: SessionRecord) => void,
  ) {}

  get quitting() {
    return this.closing
  }

  get paused() {
    return this.closing || !!this.request
  }

  watch(win: BrowserWindow) {
    // A query is advisory. Return immediately, without I/O or preventDefault.
    win.on('query-session-end', () => {
      if (this.finished) return
      this.request ??= { start: performance.now(), count: 0 }
      this.request.count++
    })
    win.hookWindowMessage(WM_ENDSESSION, (wParam) => {
      if (wParam.readUInt32LE() === 0 && this.request && !this.finished) {
        this.report('canceled', performance.now(), 0)
        this.request = undefined
      }
    })
    win.on('session-end', () => this.finish('system'))
  }

  beforeQuit() {
    this.closing = true
  }

  finish(reason: 'system' | 'quit') {
    if (this.finished) return
    this.finished = this.closing = true
    const start = performance.now()
    let failures = 0
    // Electron can terminate immediately after session-end. No asynchronous
    // work, renderer acknowledgments or installer launches on this path.
    for (const stop of this.cleanup) {
      try {
        stop()
      } catch {
        failures++
      }
    }
    if (reason === 'system' || this.request) {
      this.report(reason === 'system' ? 'confirmed' : 'quit-during-query', start, failures)
    } else {
      this.install()
    }
  }

  private report(outcome: SessionRecord['outcome'], start: number, failures: number) {
    try {
      this.record({
        outcome,
        at: new Date().toISOString(),
        queries: this.request?.count ?? 0,
        elapsedMs: Math.round(start - (this.request?.start ?? start)),
        cleanupMs: Math.round(performance.now() - start),
        failures,
      })
    } catch {
      // Session diagnostics must never prevent exit or recovery.
    }
  }
}
