# MoriTiles

An AI-assisted personal workspace with local tasks, independent desktop cards and optional MCP access. Built with TypeScript, React, Electron and SQLite.

**[Download the Windows x64 installer](https://github.com/SoloEdge-ai/MoriTiles/releases/latest/download/MoriTiles-Setup.exe)** · [Releases](https://github.com/SoloEdge-ai/MoriTiles/releases) · [Chinese guide](docs/README.zh-CN.md)

## Get started

1. Run `MoriTiles-Setup.exe` under your Windows account. The current installer has no Windows Authenticode certificate. See [release notes](docs/release-notes.md) for details.
2. Open MoriTiles. Start with a blank workspace or choose **Sample layout**. Switch between English and Simplified Chinese in **Settings → Language**. User content stays in the original language.
3. Add projects and tasks. Planned dates and deadlines are independent. Today combines planned work, due tasks and overdue open items.
4. Drag an unlocked card by its title. Drag an edge or corner to resize it. Release to save or press Esc to cancel. Use the three-dot menu to lock or hide it. Press **Ctrl+Alt+M** (**⌘+Option+M** on macOS) to bring cards forward. Press Esc to lower them. In **Settings → Keyboard shortcuts**, click the current keys and press a new combination, or choose **Reset**. On Windows, closing the manager minimizes it to the tray. Use Quit to exit.
5. Open **Settings → Updates** for manual, notify-only or install-on-exit updates. Close MCP client sessions before upgrading. Data stays in a separate local directory. Keep a separate backup before upgrading.
6. Open **AI integrations** and choose a client and an access level. The default shares only the layout. Select **Read & write** for task planning. After connecting, try “What work is left in MoriTiles today?” See the [setup guide](docs/mcp.md) for details.
7. Under **Desktop widgets**, add **Weather** or **Clock**. Each weather card starts blank. Choose a city, search by name or pick a recent result. Click the city to change it. Optional IP lookup asks for confirmation each time. The clock uses your computer's local time.

Weather data comes from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with city search based on [GeoNames](https://www.geonames.org/). The free weather service is for non-commercial use. See [data and privacy](docs/architecture.md#weather-and-clock).

The installer targets Windows 11 x64. Linux and macOS use the same application code and have package-build checks. Native installation and full desktop integration on those platforms remain experimental.

## Develop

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

