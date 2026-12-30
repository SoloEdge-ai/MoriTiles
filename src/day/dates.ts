// Use civil days so the age of a plan and Gantt columns agree across daylight saving changes.
const day = 86400000
export const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / day
export const dayText = (value: number) => new Date(value * day).toISOString().slice(0, 10)
