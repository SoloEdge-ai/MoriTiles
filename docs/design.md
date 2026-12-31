# Designing and extending MoriTiles

A card shows a small part of a workspace. Its content, position and size belong to the person using it. A menu, an editor or a view change must leave those choices intact.

## Interface rules

| Situation | Preferred behavior |
| --- | --- |
| A task appears within its own project | Show its title once. Show the project name in mixed lists. Keep planned dates and deadlines distinct. |
| A control has an obvious action | Use a short verb. Give icon buttons an accessible name. Reserve explanatory copy for conflicts, permissions and recovery. |
| A menu opens on a small card | Keep actions and an explicit close control within the card at 260 × 130 logical pixels. Support Escape and outside dismissal. Suspend dragging and resize hit targets while the layer is open. |
| An editor needs more room | Use a separate owned editor from a card, or the shared modal in the manager. Keep close and save outside the scrolling fields. Protect the draft from concurrent changes. |
| Content is long | Give names a flexible column. Truncate a compact summary only if the full value is accessible. Keep interactive controls reachable. Scroll the content region independently. |
| A person changes views | Keep search and project scope. Use one task identity and preserve dates and status. A view never fills in missing dates. |
| A control supports dragging | Offer a direct alternative. Board cards have a status selector. Compact controls need visible focus and distinct accessible names. |

Use the paper, ink, green, muted, rule and wash variables in `ui.css`. Use the existing sans-serif hierarchy for controls and the display face for page and card headings. Align related actions and use spacing and weight to establish groups. Pair color with labels, symbols or shapes. Keep translated strings near their UI context and preserve the original language of user content.

## Code ownership

- **Application shell** — `ui.tsx` loads the snapshot and routes actions. Feature views own transient presentation state. Keep shared close buttons, layers, progress, view controls, task rows and editors under `src/ui`. Keep view-specific CSS beside the component.
- **Project views** — `projects/planning.ts` handles filtering, grouping, task identity, stages and civil-day arithmetic. List, board and Gantt read the same tasks. Use the shared task status and distinguish a handoff from completion. Reopening can recover the previous open state. A reversed plan and deadline retain both markers without implying a valid duration.
- **Today** — `day/plan.ts` validates and allocates local intervals. `day/work.ts` applies confirmed changes and session transitions. `day/agenda.ts` chooses the current reminder. Keep all three independent of React and Electron.
- **Desktop** — `main.ts` owns startup and IPC dispatch. `display-hosts.ts` owns one renderer per occupied display and routes input by card ID. Keep gesture math and region selection in `card-geometry.ts`. `ui/display-surface.tsx` handles local viewports and transient previews. Keep positions out of card content components. `editor-window.ts` owns task window lifetime and display constraints. Avoid putting domain mutations in window listeners.
- **Contracts** — derive action payloads in `actions.ts` from the validated schemas in `model.ts`. Check untrusted inputs in the process that consumes them. Both IPC and MCP call the same workspace operations. Scope each MCP tool to the access it needs.
- **Storage** — keep workspace changes atomic and versioned, preserve omitted fields, and support undo. Local view preferences such as collapsed project IDs stay separate from synchronized task data. Keep location consent, cache and integration settings outside generic workspace responses.

## Checks for a change

1. Use synthetic data and add a regression at the lowest level that catches the failure. Test empty, single and multiple projects, including repeated task IDs across projects.
2. Check English and Simplified Chinese. Exercise the narrow manager, compact clock, minimum card, editor and long labels. Verify control bounds and hit targets. Opening and dismissing a menu must preserve the workspace revision. Check drops onto both empty and occupied displays, cancellation, undo and independent sibling geometry.
3. Exercise the same mutation from each applicable adapter. Check conflict, undo, data preservation and layout-only privacy.
4. Run the repository checks in [AGENTS.md](../AGENTS.md). Review artifacts and public text for machine-specific paths and personal content.

## Design references

[Vikunja project views](https://vikunja.io/changelog/whats-new-in-vikunja-0.24.0/) informed the shared project scope. [OpenProject Gantt charts](https://www.openproject.org/docs/user-guide/gantt-chart/) informed the multi-project timeline. [Windows tooltip guidance](https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/tooltips) informed short, contextual help.
