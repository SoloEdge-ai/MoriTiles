## Shared desktop rendering

- Cards on the same display share one renderer. Each card keeps its own position, size, lock, controls and content.
- Drag a card onto another display to preview its destination. Release to move it or press Escape to cancel. Undo restores the previous layout.
- A display with no remaining cards releases its window. Bringing the first card back opens it again.

## Faster Windows session handling

- MoriTiles responds to shutdown, restart and sign-out requests without waiting for each card to close. Canceling the request keeps the desktop available.
- During confirmed shutdown, the desktop stops background work and skips update installation. The saved card layout remains available at the next login.
- Display measurements now skip busy database writes and retry later. Task and layout edits retain their normal save behavior.

## Review unfinished tasks in Today

- Find **Earlier plans** on the Today card and in the manager. Expand the count to see older work. Today's progress and time slots stay unchanged until you select tasks.
- Check off an item, add it to Today, pick a new date or choose **Later** to clear the planned date. Deadlines and project membership stay intact.
- Cancel work you no longer need. Restore it from **Canceled** in the project or inbox list.
- Workspace agents can read `carryOver` separately from `today` when helping plan the day.

## Adjust each photo on the wall

- In **Fill frame**, hold the left mouse button on the image for 0.3 seconds and drag. Scroll to zoom around the pointer up to 4×. Double-click to recenter and reset zoom.
- Playback waits while you adjust the image. Drag the top strip to move the wall or an edge to resize it.
- Each wall remembers framing per image, including ordinary file renames in the original directory. Changes leave the source image intact.

## Keep a photo wall in sync with a folder

- Select **Choose folder** on a blank photo wall or in **Manage photos**. The slideshow follows additions, deletions, renames and replacements in that folder, including changes made while MoriTiles was closed.
- Each wall follows one local folder. Images play in natural filename order unless shuffle is enabled. Subfolders are excluded.
- Choose **Disconnect folder** to return to the previous manual selection. The original files stay intact.

## Photo walls

- Add a **Photo wall** in **Desktop widgets** and select multiple local images. The default interval is 30 seconds.
- Hover to pause, resume or step through photos. Open **Manage photos** to arrange the gallery, change the interval, shuffle or switch between filling the frame and showing the entire photo.
- Each wall remembers its own choices. Keep original files in place. Removing images from a wall leaves the originals intact. MCP can manage the card layout while the photo collection stays private.

## Restore desktop widgets at Windows sign-in

- MoriTiles now starts at Windows sign-in by default and restores visible cards without opening the manager.
- Choose **Settings → Startup** to change either behavior. Launch MoriTiles manually or click its tray icon to open the manager.
- Upgrades respect startup changes made in MoriTiles or Windows. Uninstalling removes the login entry.

## Plan a day and resume work

- Capture tasks in the inbox. Add context, acceptance criteria, a next action, a waiting reason and a progress history with optional links. Existing tasks and their previous undo state migrate on upgrade.
- Pick unfinished work across projects, set estimates and preview a schedule around busy times. Lock sessions and see what does not fit. Confirm or undo the plan as a group.
- Follow the current session on the Today card. End a session without completing the task. Optional system notifications contain no task names.
- Agents with workspace access can preview and confirm plans, record handoffs and report progress. Restart connected clients after upgrading. The task API now uses one status field.
- Calendar availability is entered manually or supplied by an authorized agent. Linked pull requests are recorded as references.

## Project views and compact card controls

- Switch between collapsible project lists, a status board and a Gantt timeline. Filter by project or search across projects.
- Create a project independently of desktop space. The workspace MCP connection supports `project_create`.
- Use all four card actions and an explicit close button at the minimum supported size. Task editors open in separate windows when launched from a card.

## Card size on scaled displays

- Keep the saved card size when moving a card or restarting the app on a display with fractional scaling.

## Settings and task lists

- Open **Settings** for language, keyboard shortcuts and updates. Click the current shortcut to record a replacement. **Reset** restores the default. If a combination is taken, the existing shortcut stays active.
- Project cards show each task once without repeating the project name. Today still identifies the project behind each task.
- AI integrations confirms the access level after copying a command or configuration.

## Resizable cards, weather and clock

- Drag any edge or corner of an unlocked card to resize it. Press Esc to cancel. Releasing saves one undoable change.
- Add a weather card from Desktop widgets. Choose a city by name, reuse a recent city or approve an optional one-time IP estimate. Compare multiple cities with independent cards.
- See current conditions, high and low, apparent temperature and humidity. Last known readings stay available offline. [Open-Meteo](https://open-meteo.com/) supplies weather data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free endpoint is for non-commercial use.
- Read digital and analog time together with your local date. Existing clock cards update in place.

## AI integrations

- Connect Codex, Claude Code, Claude Desktop or Cursor from the manager. Copy JSON for another local MCP client.
- Choose layout-only access or grant a trusted client workspace read and write access. Connections are opt-in.
- Five built-in skills cover everyday workspace use, projects, planning, card placement and reviews. The layout-only connection has a dedicated inspection guide. Clients can also call `get_guide`.
- MCP now starts directly in the bundled Node runtime. If you manually configured the 0.1 executable, remove that entry in the client and reconnect once in **AI integrations**.

## Install on Windows 11 (x64)

Download **MoriTiles-Setup.exe**, then run it under your normal Windows account. The installer installs or updates the app for the current user. Quit MoriTiles and disconnect active MCP sessions first.

- Create a project, add tasks, and show a Today card or clock. A sample layout is available on an empty desktop.
- Switch between English and Simplified Chinese in Settings. Existing text is preserved.
- Drag cards by their titles and press Ctrl+Alt+M to temporarily bring them forward.
- Use the optional local MCP integration for layout previews and task management.

**Trust and recovery.** The installer has no Windows Authenticode certificate. The updater verifies an Ed25519-signed manifest and the installer digest. Manual downloads can be checked against SHA256SUMS. Back up your data before installing. The installer keeps the local workspace on repair and uninstall.

This is an early release. Native installers for other platforms are outside this version. Real mixed-DPI monitor changes and Windows Show Desktop behavior still need hardware validation.
