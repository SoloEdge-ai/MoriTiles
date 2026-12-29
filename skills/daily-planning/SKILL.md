---
name: daily-planning
description: Schedule MoriTiles tasks for today or another local date while preserving deadlines and completion state.
---

# Plan a day

Read `desktop_read` and resolve relative dates against its local date. Today includes tasks planned for today, due today, and unfinished overdue tasks. A task can appear here without a planned date.

- Use planned for the day of work. Use due and optional dueTime for an explicit deadline. Use local YYYY-MM-DD and 24-hour HH:mm. Never infer a deadline from a work date.
- For “work on the review today” find the review and send `task_put` with just projectId, id, planned equal to the returned date, and expectedVersion. An existing Friday deadline stays intact.
- For “remove the deadline” set due to null. This also clears dueTime. Omit planned to keep the work date. Set planned to null only to unschedule.
- For several changes, carry forward the returned version. If it conflicts, re-read before proceeding. Verify the changed fields and Today membership using `desktop_read`. Report any remaining overdue items.
