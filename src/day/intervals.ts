// Local civil minutes, with the end excluded. Adjacent intervals can share an endpoint.
export type Interval = { from: number; to: number }
export function minutes(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
}
export function clock(value: number) {
  const two = (n: number) => String(n).padStart(2, '0')
  return two(Math.floor(value / 60)) + ':' + two(value % 60)
}
export function interval({ start, end }: { start: string; end: string }): Interval {
  return { from: minutes(start), to: minutes(end) }
}
export const length = (slot: Interval) => slot.to - slot.from

export function exclude(free: Interval[], occupied: Interval): Interval[] {
  const { from, to } = occupied
  if (to <= from) return free
  const remaining: Interval[] = []
  for (const slot of free) {
    if (slot.to <= from || slot.from >= to) remaining.push(slot)
    else {
      if (slot.from < from) remaining.push({ from: slot.from, to: from })
      if (slot.to > to) remaining.push({ from: to, to: slot.to })
    }
  }
  return remaining
}

// Find the earliest set of openings that can hold the work. For example, if it
// needs 30 continuous minutes, skip a 20-minute opening even when it comes first.
export function allocate(free: Interval[], effort: number, minimum: number, deadline: number) {
  const limit = Math.floor(effort / minimum)
  const chosen: Interval[] = []
  if (limit === 0) return chosen
  let capacity = 0
  for (const open of free) {
    if (open.from >= deadline) break
    const slot = { from: open.from, to: Math.min(open.to, deadline) }
    if (length(slot) < minimum) continue
    chosen.push(slot)
    capacity += length(slot)
    if (chosen.length > limit) {
      const shortest = chosen.reduce((a, b) => (length(a) < length(b) ? a : b))
      chosen.splice(chosen.indexOf(shortest), 1)
      capacity -= length(shortest)
    }
    if (capacity >= effort) break
  }

  // Leave at least the minimum for every subsequent session. Filling the
  // first opening greedily could leave a final fragment too short to use.
  let remaining = effort
  return chosen.map((slot, index) => {
    const reserved = minimum * (chosen.length - index - 1)
    const duration = Math.min(length(slot), remaining - reserved)
    remaining -= duration
    return { from: slot.from, to: slot.from + duration }
  })
}
