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
| desktop_read | Returns projects, tasks, Today, revision and current undo target. |
| project_create | Create a project without a card. Pass a new stable id, title and expectedVersion. Read before retrying to avoid duplicates. |
| widget_put | Use a stable id and a kind of project, today, clock or weather. Weather cards start blank. Choose the city directly on the card. Location settings and weather queries stay outside MCP. New project cards create their project. Partial writes preserve omitted fields. Use visible, locked or remove for lifecycle changes. |
| task_put | Use projectId and id. Supply text on creation. planned and due use YYYY-MM-DD, dueTime uses HH:mm. Pass null to clear dates or time. Set done to complete or reopen. An open task with started=true appears in progress. Set started=false to move it back to To do. Omitted fields keep their values. |
| layout_apply | Send moves first for preview. Supply the same moves, commit=true, expectedVersion and topology from the preview to commit. All moves succeed or none do. |
| desktop_undo | Pass undoId and expectedVersion of the exact most recent change. Any intervening mutation prevents stale undo. |

Example input for a placement preview, using the display ID returned by layout_read:

```json
{"moves":[{"id":"today","placement":{"displayId":"1","x":24,"y":32,"width":362,"height":408}}]}
```

Coordinates are work-area-relative DIP. The client should read layout_read again after the desktop has refreshed. When live is false, the saved plan is available but no recent measured result is asserted. The tools do not execute scripts, read arbitrary local files, control other applications or change update settings.
