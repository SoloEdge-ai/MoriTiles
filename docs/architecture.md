# Runtime and permissions

## Data model

The Electron main process and each MCP process open the same local SQLite database using Node's built-in SQLite module. Each command runs through Workspace. The initial schema stores a versioned JSON document for one personal workspace, one previous state for undo and a separate live-position row. SQLite WAL mode and a short immediate transaction serialize updates. A caller supplying an obsolete version gets a conflict. Identical task writes preserve the revision. The implementation favors small personal task lists. Every edit currently rewrites the document.

The desktop owns screen detection and publishes a display snapshot on startup and topology changes. The MCP entry point runs directly in Electron's Node runtime with no GUI startup. It reads this cache from SQLite, including while the desktop is offline. Display changes leave workspace revisions and undo intact. Both entry points and the embedded guides ship in one versioned installation.

Schema 2 migrates current and undo task images in one transaction. A task has a single status, with an optional prior status for reopening. The inbox is a virtual project. A task move updates schedule references by composite key. A progress entry belongs to one task and its event ID suppresses duplicate deliveries.

A daily plan stores ordered task references, local working hours, busy intervals, sessions and outstanding time. Preview is read-only. Confirmation recomputes the plan against the expected workspace revision and clock, then checks it against the preview before a single atomic save. Past and running sessions survive replanning. Ending work updates effort and preserves a resume note independently of completion. Optional OS notifications contain no task content.

Projects exist independently of cards. Removing a card leaves its tasks intact. A task key is the project ID plus its task ID. Today includes tasks planned for the local day, open deadlines through today and due follow-ups. A future due date does not exclude work explicitly planned for today. Changing the language does not translate user content. Display names created by the sample layout are ordinary editable content.

Each workspace read derives `carryOver` from actionable tasks with an earlier planned date, excluding keys already in `today`. Local midnight changes the view without creating tasks, changing the workspace revision or reserving sessions. Both Today surfaces initially show up to three items from the last seven calendar days. Older work stays accessible through the count. Only explicit edits or confirmed selections change a planned date. Canceled tasks retain history and the previous open status for restoration. They contribute to neither project totals nor completion counts.

## Desktop and displays

The main process owns the management window, tray, global shortcut, and one transparent frameless window per display with visible cards. A display also gets a temporary window when the pointer carries its first card onto it. Renderers run sandboxed with context isolation, local content and a narrow preload bridge. Every half second the desktop checks the revision, local date and display fingerprint. On resume it re-evaluates the layout. Measurement reports expire after six seconds or immediately on a revision or topology change.

Settings sends only the preference that changed. The main process validates the shortcut and registers a new combination before saving preferences. It releases the previous combination only after the save succeeds. If registration fails at startup, Settings shows the conflict and lets the user retry or choose another combination.

Electron display IDs identify monitors. Each home and current target uses DIP relative to a display work area. Screen bounds and workArea are global DIP. Windows pixels, workPixels and measured coordinates use the native DIP conversion. Other platforms currently scale sizes and keep native origins. Display IDs can change with a driver or dock. A disconnected screen causes temporary placement or a folded card when space is exhausted. Dragging a temporarily placed card updates its fallback. Reconnecting restores the home position. Manual drag allows overlap. Batch layout changes reject collisions, moved locks and stale versions.

Each display renders one React tree. Same-origin blank frames provide per-card viewports for responsive styles, focus, dialogs and scrolling. React portals share the host preload and renderer. The main process accepts gesture messages from the owning display's main frame and maps measured rectangles back to individual cards. On Windows and Linux, Electron's experimental [setShape](https://www.electronjs.org/docs/latest/api/browser-window#winsetshaperects-windows-linux-experimental) limits hit testing to card and preview rectangles. On macOS the host ignores input between cards according to the pointer location.

The source frame retains pointer capture while the destination displays a preview. A drop saves one versioned placement using the pointer's display, grab offset and logical size. The work area constrains the final bounds. Resize stays on the original display. Escape, lost capture, changed topology or a concurrent workspace revision cancels the gesture. A move preserves card identity and hands off the list scroll offset or current photo ID in memory. The last card leaving a display releases its window.

Windows display hosts are ordinary non-topmost windows until summoned. They do not attach to the Explorer desktop. Win+D, shell restarts, physical hotplug, mixed DPI, focus behavior, Wayland window positioning and macOS spaces still need device testing. No screenshots or other apps' content are used to inspect a layout.

## Windows session lifecycle

The desktop treats a Windows shutdown, restart or sign-out query as a request for an immediate answer. Every window, including a child editor, shares the same lifetime. Queries pause background polling and reminders without closing windows or writing to disk. A canceled request resumes ordinary desktop behavior. Only a confirmed session end runs synchronous cleanup, once across all windows. It cancels downloads and weather requests, stops timers and folder monitors, releases the shortcut and tray, and closes the workspace. Electron then terminates its renderers. Staged updates can launch on ordinary quit only.

Display samples, live geometry and removal of the live marker skip a busy SQLite writer. The next poll retries display publication and the next heartbeat refreshes the geometry. A skipped disconnect expires within six seconds. Normal edits retain their transaction and lock timeout. The latest session outcome replaces `last-session.json` in the local data directory. It contains a timestamp, query count, outcome, elapsed and cleanup times, and a cleanup failure count. Elapsed time includes time spent waiting for Windows to decide. No task data or paths are recorded.

For a repeatable Windows resource check, build the app and run `node scripts/measure-desktop.mjs`. It starts a disposable profile with synthetic displays, no manager, hardware acceleration disabled and 0, 1, 6, 12 and 20 hidden clocks. Each step warms up for 2.5 seconds and samples the desktop process tree for five seconds. The output reports private memory in MiB and CPU time as a percentage of total logical processor capacity. It excludes MCP clients. Compare runs under similar conditions. Visible windows, photo decoding and GPU activity can change these results.

## Photo walls

Each photo wall has a private random album key. The workspace retains this key through layout changes and undo. Public snapshots omit it. Recreating a removed widget with the same ID starts a fresh album. The desktop removes orphaned album metadata after the corresponding workspace undo expires.

The desktop stores local file paths, display order, manual selection and playback settings in unencrypted JSON under `PhotoWalls` in the app data directory. Back up that directory and the original images separately from the workspace database. Removing a photo or card never deletes source images. The slideshow skips unavailable files. Automatic transitions use in-memory state and leave workspace revisions and undo untouched.

The native picker accepts individual files or one local directory per wall. While linked, the folder supplies the slides and the manual collection remains intact. Folder contents are read-only in MoriTiles. Disconnecting restores the manual collection. The main process stores the directory and its index locally, validates file size and format, and serves image data by opaque ID to the matching card and its editor. The editor displays the folder's base name. MCP receives no folder names, paths, album details or image data.

The desktop sorts direct regular files by natural filename order and skips subdirectories and symbolic links. It groups file system events into scans, checks directory availability every two seconds and periodically rescans to catch missed notifications. Unchanged files keep their IDs. Replacements receive new IDs to invalidate cached images. Losing access clears the display and schedules a retry. Startup reconciles changes made while offline. Detaching, removing a card or closing the app stops monitoring. A late scan cannot overwrite a newer selection.

Each framed photo stores its focus point in normalized image coordinates and its zoom relative to the minimum cover scale. Resizing recomputes and clamps the visible rectangle. Dragging and wheel previews stay in the renderer until release or the end of a zoom gesture. The slideshow suspends during adjustments without changing the saved pause setting.

Only framed images need a local SHA-256 digest. An unchanged file reuses its saved digest. After a rename, the desktop checks the device, file number and size before verifying the bytes of a candidate. Separate copies retain independent photo IDs. Manual albums check framed files in place and look for a missing file only in its original directory. The desktop never adds neighbors to a manual selection. Only the framing values and opaque photo ID reach the photo renderer. File identifiers and digests stay in the private album.

## Weather and clock

The main process checks the requesting display host and the weather card ID before handling a weather request. A new card makes no network requests until the user searches or chooses a city. Each card can use a different city. Search terms go to [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api). After selection, the [forecast endpoint](https://open-meteo.com/en/docs) receives coordinates rounded to two decimals and returns current conditions and the city's daily high and low. Temperatures are rounded to whole degrees Celsius. The service is subject to [Open-Meteo's free non-commercial terms](https://open-meteo.com/en/terms).

An optional one-time lookup asks for confirmation before contacting [IPWHOIS](https://ipwhois.io/documentation). The provider sees the public IP and may return a city far from the user. The user selects the proposed city before weather requests begin. There is no saved geolocation permission. Closing the picker, selecting a city or closing the widget aborts a pending lookup. The app excludes the IP field from its request and never logs provider responses.

The desktop stores selections, the last forecast and up to five recent cities in a local unencrypted weather.json file, outside the workspace, backups and MCP API. Clearing a card keeps recent cities. Quit the app and remove weather.json to forget all weather choices. Visible cards refresh every 20 minutes, retain cached readings offline and respect provider rate limits. The analog and digital clock runs locally without a network connection.

## Storage and recovery

Windows uses `%LOCALAPPDATA%\MoriTiles`. Other systems use the Electron application data directory with a MoriTiles subdirectory. Program binaries are separate from user data. Data/workspace.db contains tasks, projects and layout. Preferences are stored separately. Backups are consistent SQLite copies made with VACUUM INTO and checked for integrity. They are local, unencrypted, and not automatically pruned.

Before a manual restore, quit the desktop and disconnect all MCP sessions. Preserve a copy of the entire data directory including WAL files. Verify the chosen backup and copy it to a fresh Data directory as workspace.db. Never combine an old snapshot with another revision's WAL. Starting the app with a newer unknown schema is rejected. Version 1 supports new databases only. Future schema changes require migration and interrupted-upgrade tests before release.

## Windows login

The per-user installer registers the quoted installed executable with `--login` once, including upgrades from a version without this feature. A per-user initialization marker prevents repairs and upgrades from restoring an entry the user removed. Full uninstall clears the login command, Windows approval value and marker. No MCP client or development build registers a login item.

The manager reads Windows startup approval for the named user entry. Only its startup switch changes that registration. The independent manager-at-login preference defaults to false. Login restores visible cards without activating the manager. Manual launches still open it, including a second launch from the Start menu. Tests use a temporary profile and a simulated login switch. The Windows installer job checks real registration on a disposable runner.

## Updates

The Windows installer is per-user NSIS. The installed program runs a backup before replacement. Active MoriTiles processes block installation. Manual, notify-only (default) and install-on-exit modes are available. Automatic mode checks on startup and daily while the desktop runs. A signed metadata document pins a GitHub release tag, version, platform, file name, length and SHA-256. The client verifies the embedded Ed25519 public key and digest before launching the installer. Metadata is JSON, a YAML 1.2 subset. Application-level verification does not provide Windows Authenticode trust.

The update request uses public GitHub release assets and does not upload personal workspace data. Without a network, local tasks and layout still work. There is no background service, forced restart, scheduled task or listening network port. If setup fails after file replacement, rerun the matching installer. Automatic rollback of application binaries and full recovery after power failure are not implemented.

## Delivery

Windows, Linux and macOS build on GitHub-hosted runners. The Windows job tests the installer on a clean hosted VM. A push to main publishes only after checking the associated merged PR. Set the base version to X.Y.0 in package.json and the lockfile for a new series. The patch number counts first-parent commits since that version change. Use merge commits or squash merges. Secrets live in the release environment restricted to main. Keep release credentials and personal data out of PR code and logs. Reruns do not overwrite a published release.
