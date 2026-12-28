# Optional local MCP access

The app never edits your client configuration. In Codex, add this example to your own config.toml after replacing the placeholder with the absolute executable path.

```toml
[mcp_servers.moritiles]
command = 'C:\Path\To\MoriTiles.exe'
args = ['--mcp-readonly']
```

Use the target of the installed Windows shortcut. For development, use the Electron executable and pass the absolute repository directory as the first argument. Reload the client. Remove this section to disconnect. Use `--mcp` instead of `--mcp-readonly` only for a trusted client. The client starts a windowless stdio process, which exits on EOF. There is no server port or permanent service.

| Tool | Contract |
| --- | --- |
| layout_read | The only tool exposed in read-only mode. Returns display geometry, titles, home and target positions, locks, visibility and fresh window measurements. Treat titles as potentially private. No task text. |
| desktop_read | Returns projects, tasks, Today, revision and current undo target. |
| widget_put | Use a stable id and a kind of project, today or clock. New project cards create their project. Partial writes preserve omitted fields. Use visible, locked or remove for lifecycle changes. |
| task_put | Use projectId and id. Supply text on creation. planned and due use YYYY-MM-DD, dueTime uses HH:mm. Pass null to clear dates or time, and done to complete or reopen. |
| layout_apply | Send moves first for preview. Supply the same moves, commit=true, expectedVersion and topology from the preview to commit. All moves succeed or none do. |
| desktop_undo | Pass undoId and expectedVersion of the exact most recent change. Any intervening mutation prevents stale undo. |

Example input for a placement preview, using the display ID returned by layout_read:

```json
{"moves":[{"id":"today","placement":{"displayId":"1","x":24,"y":32,"width":362,"height":408}}]}
```

Coordinates are work-area-relative DIP. The client should read layout_read again after the desktop has refreshed. When live is false, the saved plan is available but no recent measured result is asserted. The tools do not execute scripts, read arbitrary local files, control other applications or change update settings.
