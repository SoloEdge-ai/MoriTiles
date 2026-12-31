# MoriTiles

An AI-assisted personal workspace with local tasks, independent desktop cards and optional MCP access. Built with TypeScript, React, Electron and SQLite.

**[Download the Windows x64 installer](https://github.com/SoloEdge-ai/MoriTiles/releases/latest/download/MoriTiles-Setup.exe)** · [Releases](https://github.com/SoloEdge-ai/MoriTiles/releases) · [Chinese guide](docs/README.zh-CN.md)

## Get started

1. Run `MoriTiles-Setup.exe` under your Windows account. The current installer has no Windows Authenticode certificate. See [release notes](docs/release-notes.md) for details.
2. Open MoriTiles. Start with a blank workspace or choose **Sample layout**. Switch between English and Simplified Chinese in **Settings → Language**. User content stays in the original language.
3. Add projects and tasks. Planned dates and deadlines are independent. Today combines planned work, due tasks and overdue open items.
4. Drag an unlocked card by its title. Move the pointer onto another display to preview the drop there. The card keeps its logical size if it fits. Drag an edge or corner to resize it on its current display. Release to save or press Esc to cancel. Use the three-dot menu to lock or hide it. Press **Ctrl+Alt+M** (**⌘+Option+M** on macOS) to bring cards forward. Press Esc to lower them. In **Settings → Keyboard shortcuts**, click the current keys and press a new combination, or choose **Reset**. On Windows, closing the manager minimizes it to the tray. Use Quit to exit.
5. Open **Settings → Updates** for manual, notify-only or install-on-exit updates. Close MCP client sessions before upgrading. Data stays in a separate local directory. Keep a separate backup before upgrading.
6. Open **AI integrations** and choose a client and an access level. The default shares only the layout. Select **Read & write** for task planning. After connecting, try “What work is left in MoriTiles today?” See the [setup guide](docs/mcp.md) for details.
7. Under **Desktop widgets**, add **Weather** or **Clock**. Each weather card starts blank. Choose a city, search by name or pick a recent result. Click the city to change it. Optional IP lookup asks for confirmation each time. The clock uses your computer's local time.
8. Add a **Photo wall** and choose **Add photos** to select one or more local images. Two or more photos start a slideshow, changing every 30 seconds. Hover over the card to pause, resume or step through the photos. Open **Manage photos** to reorder or remove photos, shuffle, change the interval (1 second to 24 hours) or fit the entire image in the frame.

To follow a local folder, choose **Choose folder** on a blank wall or in **Manage photos**. The wall plays images at the top level in natural filename order. Adding, replacing, renaming or deleting a file updates the slideshow automatically. Empty folders work too. Each wall follows one folder at a time. Use **Change folder** to switch or **Disconnect folder** to return to the previous manual selection.

With **Fill frame** selected, hold the left mouse button on the image for 0.3 seconds and drag to reposition it. Scroll to zoom up to 4× around the pointer. Double-click to reset. The top strip moves the wall and the edges resize it. With the photo focused, use the arrow keys to pan, + and − to zoom, and 0 to reset. Framing is saved per photo and follows a regular rename in the same directory. Moving a file to another folder or changing its contents may reset the framing.

Photo walls link to the original files. Removing a photo from a wall or disconnecting a folder leaves the originals intact. Supported formats include JPEG, PNG, WebP, GIF and BMP up to 40 MiB per file. See [photo storage and privacy](docs/architecture.md#photo-walls).

Weather data comes from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with city search based on [GeoNames](https://www.geonames.org/). The free weather service is for non-commercial use. See [data and privacy](docs/architecture.md#weather-and-clock).

The installer targets Windows 11 x64. Linux and macOS use the same application code and have package-build checks. Native installation and full desktop integration on those platforms remain experimental.

## Windows startup

Open **Settings → Startup** to control what happens when you sign in. **Start MoriTiles at sign-in** is on by default. **Open the manager at sign-in** is off. Your visible cards return to their saved positions. Open the manager from the tray or launch MoriTiles manually at any time.

Turning off startup in MoriTiles or Windows is respected on subsequent launches and upgrades. Uninstalling removes the login entry.

## Plan today

Capture a title in the inbox from **Projects and tasks**, or add a task directly to **Today**. A task can have a description, acceptance criteria, next action, owner, follow-up date and progress entries with HTTPS references. Moving a task to Waiting keeps it out of the schedule. Mark a handoff ready for review when it needs your attention.

**Earlier plans** on the Today card and in the manager keeps unfinished tasks visible after their planned day. The first three recent items appear automatically, with work in progress first. Expand the section to see older items. Tasks due today or overdue stay in the main list. Reviewing earlier plans leaves today's progress and schedule unchanged.

Check off a finished task directly. Open its menu to **Add to Today**, **Reschedule**, choose **Later** to clear only the planned date, or **Cancel task**. You can restore a canceled task from **Canceled** in its project or inbox in list view.

1. Open **Today** and pick work to resume or add an action from another project. Order the selection and estimate the minutes remaining. Choose **List only** to save without a timetable.
2. Choose **Preview schedule**. Enter your available hours and busy intervals. Check the proposed sessions, lock any fixed times, and review unscheduled effort. Confirm to apply the plan in one change.
3. For an agent-assisted plan, copy the planning request from the preview and give it to an agent connected with workspace read/write access. The request contains task identifiers and time constraints. The agent can use authorized calendar availability and propose a new order through [MCP](docs/mcp.md). Review the proposal before it is committed. MoriTiles does not contact an AI provider itself.
4. Add a **Today** card under **Desktop widgets**. Start a session during its slot. In the manager, end the session with an optional note for next time. Mark the task complete when the result is ready. Enable session notifications in Settings if desired.

## Projects and tasks

Use **Projects & tasks** to search across projects or select one. Switching views keeps the current search and project selection. Creating a project here leaves **Show on desktop** off by default. Creating one from **Desktop widgets** selects it by default.

- **List** groups tasks by project. Collapse individual projects or all of them. Each header shows progress for the entire project. Completed tasks have their own disclosure.
- **Board** groups work by To do, In progress, Waiting and Done. Drag a task between columns or use its status selector. Reopening a completed task restores its previous open state.
- **Gantt** shows 7, 14 or 28 days. A circle marks planned work and a diamond marks a deadline. A bar spans the two dates when they are in chronological order. A single date stays a single marker. Click an unscheduled task to set dates or an off-screen date to jump to it.

Use the close button or Escape to dismiss card options. Opening the task editor from a card leaves the desktop layout unchanged.

## Develop

See the [design and engineering guide](docs/design.md) before extending the interface or its data model.

Use Node.js 24 LTS and npm.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run smoke
npm start
```

Use `npm run pack` for a local unpacked app or `npm run package:win` on Windows for the NSIS installer. Outputs are in `artifacts/release`. Smoke tests use an isolated profile and hidden windows on a graphical host. The installer lifecycle test is restricted to clean GitHub-hosted Windows runners.

## Documentation

- [Optional MCP setup and tool contracts](docs/mcp.md)
- [Storage, permissions, updates and limitations](docs/architecture.md)
- [Release checklist and roadmap](docs/checklist.md)

