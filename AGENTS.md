# Working on MoriTiles

Use English for source identifiers, comments, tests, documentation, commits, pull requests, issues and release notes. Localized resources may contain translated UI strings. Every translated document must have an English counterpart. Keep the brand MoriTiles unchanged.

Use Node.js 24 and npm ci. Run npm run typecheck, npm test, npm run build and npm run smoke before proposing changes. The smoke test uses real Electron processes, invisible windows, synthetic displays and temporary data. Never use a personal profile as a fixture. Never modify an MCP client's configuration.

Keep the desktop and MCP adapters on the same versioned workspace. A layout-only connection must never expose task text. Keep update signing credentials out of source, artifacts and logs. Never grant release permissions to untrusted PR jobs.

Only merge after checks pass. The push to main from a merged PR drives the release workflow. Confirm the published tag matches the merge SHA and verify the downloaded assets. Do not hand-edit published binaries.

Follow [the design and engineering guide](docs/design.md) across the renderer, main process, persistence and MCP. Reuse controls, isolate domain rules from views and validate writes at the shared workspace boundary. Cover compact windows, both locales and changing data with synthetic tests. Check staged content, test fixtures, PR text and release material for personal paths or real workspace data before publication.
