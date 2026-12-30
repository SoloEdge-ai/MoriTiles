# Optional local MCP access

Open **AI integrations** in the manager. Choose a permission level for this connection and click **Connect**. Check the proposed client and scope. You can also copy a command or JSON for manual setup. Only connect local clients you trust. They may share tool results with their model provider.

| Client | Setup |
| --- | --- |
| Codex | Confirm registration via the Codex CLI. An existing moritiles entry is left in place. |
| Claude Code | Confirm user-level registration via the Claude CLI. |
| Claude Desktop | Confirm installation of the generated local .mcpb bundle. If file association is unavailable, import the selected file in Settings → Extensions. Keep this machine-specific file private. |
| Cursor | Review the MCP installation link in Cursor and approve the setup there. |
| Other local stdio clients | Copy JSON and merge the moritiles entry into the client's MCP settings. |

MoriTiles never edits a client settings file. CLI registration needs the native client executable on PATH. If unavailable, run the copied command in PowerShell on Windows or a POSIX terminal elsewhere. Reload the client and start a new conversation. Changing the selector only affects new connections. To change access or revoke it, remove the server or extension in the client and end the running session.

**Layout only** shares monitor geometry, card titles and positions. Try “Where are my MoriTiles cards?” **Read & write** allows the client to read and change all projects, tasks and cards. Try “Plan the review for today and keep its Friday deadline.” Permission to use individual tools and load skills depends on the client.

## Discovery and startup

The client launches the installed executable in Node mode with `ELECTRON_RUN_AS_NODE=1`, the absolute path to `resources/mcp.cjs` and one access argument (`--mcp-readonly` or `--mcp`). Use the generated setup for this release. If you set up a direct executable-only command in 0.1, remove it and reconnect once. No TCP listener, extra Node installation, repository or separate skill download is needed.

Server instructions describe the active scope. The [MCP Skills extension](https://skills.extensions.modelcontextprotocol.io/) publishes verified skill resources. The same Markdown is available through `get_guide` without a skills-aware client. Layout access offers only `layout-inspection`. Workspace access offers `moritiles`, `project-management`, `daily-planning`, `desktop-organization` and `workspace-review`. Guides never include workspace data.

The desktop publishes display geometry to SQLite. Start it once to initialize the layout. When the desktop is closed, MCP uses the last known display configuration. Open MoriTiles to refresh measurements after changing monitors.

| Tool | Contract |
| --- | --- |
| get_guide | Read the scope's default guide or supply a topic from its list. Available with both permissions. |
| layout_read | Returns display geometry, titles, home and target positions, locks, visibility and fresh window measurements. Treat titles as potentially private. No task text. Available with both permissions. |
| desktop_read | Returns projects, tasks, today, carryOver, plans, revision and current undo target. Use carryOver to offer earlier unfinished work separately from today's commitments. |
| project_create | Create a project without a card. Pass a new stable id, title and expectedVersion. Read before retrying to avoid duplicates. |
| widget_put | Use a stable id and a kind of project, today, clock, weather or photos. Weather and photo walls start blank. The user chooses the city or local images in MoriTiles. Location settings, weather queries and photo albums stay outside MCP. New project cards create their project. Partial writes preserve omitted fields. Use visible, locked or remove for lifecycle changes. |
| task_put | Use projectId and id, plus text for capture. Use __inbox__ for unassigned work. Supply status (todo, doing, waiting, done, canceled), optional description, acceptance, nextAction, owner (me, agent, other), review, waitingFor, followUp, estimate and minSession. Dates use YYYY-MM-DD and dueTime uses HH:mm. Set planned to null to defer while preserving the project and deadline. Use moveTo for a project transfer. Omit unchanged fields, use null to clear optional details. |
| day_plan | Preview the full selection with date, order, optional start/end, busy and locked intervals, and expectedVersion. Re-send the approved input with previewId to commit the entire plan. |
| work_session | Use action start or finish with date, start, projectId, id and expectedVersion. Finish can supply a nextAction. Ending a session leaves the task open. |
| layout_apply | Send moves first for preview. Supply the same moves, commit=true, expectedVersion and topology from the preview to commit. All moves succeed or none do. |
| desktop_undo | Pass undoId and expectedVersion of the exact most recent change. Any intervening mutation prevents stale undo. |

## Task handoffs and scheduling

For meaningful changes, attach progress to task_put with a stable eventId, summary, source and optional HTTPS url. Use the current expectedVersion. Each event is recorded once per task with a local observation time. A merge can be one of many events. Report what remains, then let the task's owner verify the outcome. No background GitHub synchronization is performed.

Call get_guide with daily-planning for a complete workflow. A day_plan request includes every selected task in priority order. Each order entry contains projectId and id. The optional estimate and minSession are in minutes. Busy intervals use start and end in local HH:mm. Locked intervals include the same times plus both task IDs. Check plan.unscheduled for missing estimates, deadline conflicts and insufficient time. No event is written to a calendar. Confirm the preview with the user before committing.

Version 0.3 uses status in place of the earlier completion flags. Restart connected clients after an update to load the current tools and guides.

## Layout

Example input for a placement preview, using the display ID returned by layout_read:

```json
{"moves":[{"id":"today","placement":{"displayId":"1","x":24,"y":32,"width":362,"height":408}}]}
```

Coordinates are work-area-relative DIP. The client should read layout_read again after the desktop has refreshed. When live is false, the saved plan is available but no recent measured result is asserted. The tools do not execute scripts, read arbitrary local files, control other applications or change update settings.
