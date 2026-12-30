import { watch, type FSWatcher } from 'node:fs'
import { directoryStamp } from './folder'

// Manual albums track only explicitly framed files, without subscribing to
// events for every directory containing a selection.
export class ManualMonitor {
  readonly directory = undefined
  private timer?: NodeJS.Timeout
  private stopped = false
  constructor(private readonly reconcile: () => Promise<boolean>) {
    this.schedule(0)
  }
  private schedule(ms: number) {
    this.timer = setTimeout(async () => {
      try {
        await this.reconcile()
      } catch {
        // Retry if a file is still being written or the volume is offline.
      }
      if (!this.stopped) this.schedule(3000)
    }, ms)
    this.timer.unref()
  }
  close() {
    this.stopped = true
    clearTimeout(this.timer)
  }
}

// Coalesce file-copy bursts. A lightweight directory check also detects moves
// or remounts that invalidate a native watcher without delivering an event.
export class FolderMonitor {
  private handle?: FSWatcher
  private timer?: NodeJS.Timeout
  private readonly poll: NodeJS.Timeout
  private stamp?: Awaited<ReturnType<typeof directoryStamp>>
  private stopped = false
  private scanning = false
  private rerun = false
  private lastScan = 0

  constructor(
    readonly directory: string,
    private readonly reconcile: () => Promise<boolean>,
  ) {
    this.poll = setInterval(() => void this.check(), 2000)
    this.poll.unref()
    void this.check(true)
  }
  private async check(initial = false) {
    const stamp = await directoryStamp(this.directory)
    if (this.stopped) return
    const changed = stamp?.identity !== this.stamp?.identity || stamp?.modified !== this.stamp?.modified
    if (stamp?.identity !== this.stamp?.identity) this.release()
    this.stamp = stamp
    const needsWatch = !!stamp && !this.handle
    if (needsWatch) {
      try {
        const handle = watch(this.directory, { persistent: false }, () => this.schedule())
        this.handle = handle
        handle.on('error', () => {
          if (this.handle === handle) this.release()
          this.schedule()
        })
      } catch {
        // Some file systems support directory reads but not notifications.
      }
    }
    if (initial || changed || needsWatch || Date.now() - this.lastScan >= 30000)
      this.schedule(initial ? 0 : 180)
  }

  private schedule(delay = 200) {
    if (this.stopped || this.timer) return
    if (this.scanning) {
      this.rerun = true
      return
    }
    this.timer = setTimeout(() => void this.run(), delay)
    this.timer.unref()
  }
  private async run() {
    this.timer = undefined
    if (this.stopped) return
    this.scanning = true
    try {
      // A missing folder may return with exactly the same identity and timestamp.
      this.lastScan = (await this.reconcile()) ? Date.now() : 0
    } catch {
      this.lastScan = 0
    } finally {
      this.scanning = false
      if (this.rerun) this.schedule()
      this.rerun = false
    }
  }
  private release() {
    this.handle?.close()
    this.handle = undefined
  }
  close() {
    this.stopped = true
    clearInterval(this.poll)
    clearTimeout(this.timer)
    this.release()
  }
}
