# Release checklist

1. Verify the base repository, the reviewed commit and checks. Never merge a failing PR.
2. Confirm builds on Windows, macOS and Linux. Check isolated MCP handshakes and the packaged Windows smoke test.
3. Validate setup, repair, preservation on uninstall and reinstall on the dedicated Windows runner. Verify a real previous-version upgrade when an earlier release exists.
4. After merging, inspect the run for the exact main SHA. Check the tag and public assets. Verify the downloaded manifest signature and digest against the embedded key.
5. Separately validate hardware hotplug, mixed scaling, tray recovery, keyboard accessibility and Show Desktop. Record what was actually tested.
6. Check weather selection, cache isolation, permission denial and cancellation with simulated IP responses. Future work includes more complete recovery tooling, native macOS and Linux distribution and Authenticode signing.
