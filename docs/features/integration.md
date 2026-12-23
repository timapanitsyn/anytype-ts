# Desktop integration v0.58.0

## Combined development branch

Use `feature/kanban-calendar-v0.58.0` for current Desktop work. This branch includes Discussions, the Calendar Week concept and experimental Kanban Object grouping. The earlier branches remain historical checkpoints. The published Discussions 2.1.0 installer does not include these experiments.

- In Kanban, select an Object property for grouping. Each linked object that occurs in the filtered records gets its own column. A task linked to several objects appears in several columns. The grouping preference and manual order are local to the account, space and view. Explicit sorting takes precedence. Manual placement requires fully loaded source and destination columns.
- In Calendar → Layout → Display → Week, use Add Property under grouping (Status, Tags, Object) or card color (Status, Tags). Confirming property creation uses the normal Anytype property workflow. Canceling keeps the previous choice.
- Drag between groups of a multi-value property to move the source link or add the destination link. The task is shared. Moving to a different day changes the date for all appearances. Click × to remove only the current link. Removing the last link leaves the property empty. View filters can hide the resulting task.
- Test with disposable records. Changing a task's properties writes to the original object through the existing desktop API and can sync to other devices. Heart and Android remain unchanged.

The board discovers distinct columns through a subscription to IDs and the grouping property for all matching records. Test very large boards separately. The Week fixture's bounded rendering results do not establish Kanban performance.

### Checks for d39d3b9

TypeScript, Biome and ESLint passed for the changes. Seven focused Vitest files passed all 86 tests. The full suite had 2,731 passes, 60 skips and 102 failures. Running the same command (`bunx vitest run --maxWorkers=4`) on the integration baseline at `45ae555` produced exactly the same 102 failing test names and 60 skips, with 2,720 passes.

An isolated Chromium fixture using synthetic services passed 30 checks. It exercised the Week selector callbacks, adding and moving assignments, removing one assignment, and the Kanban card click handlers. On 10,000 synthetic Week records, the initial grouped query requested 500 and rendered 24 cards in four rows. The fixture substituted leaf controls and backend services. The full Kanban drag path and synchronization against a real workspace still need manual verification.

Windows x64 test build `Anytype-Kanban-Calendar-v1-0.58.0-x64.exe` (269,935,751 bytes), SHA-256 `809D60691B4D3D56A6F312827232B0577E6268BF010DDCF553645DB50A691D06`. Installer SHA-512 matched the builder manifest. Packaged JS and CSS matched the production build and the native helper matched the baseline. The packaged runtime returned v24.22.3 with exit code 0 under `ELECTRON_RUN_AS_NODE=1`. Installation and GUI startup with a real profile were not tested.

## Historical baseline

The working branch `integration/desktop-v0.58.0` combines Discussions (`fork/discussions-v0.58.0`, `87d117d`) and Calendar Week v1.4 (`feature/calendar-week-v0.58.0`, `bc09fd7`). Source merge `ad306ec` resolves the translation conflict by preserving both Russian dictionaries and fallback handling. The feature branch `feature/kanban-v0.58.0` merged this source at `9d87b09`. The source feature branches remain available for independent updates.

### Baseline verification

- Exact source comparison found no unexpected changes to either feature outside the combined translation files. All 40 Discussions and 12 Calendar English translation additions are present; Russian keys are disjoint and have English defaults.
- Desktop and Electron TypeScript checks passed. Four focused Vitest files passed, 55 tests total: Discussions store, chat window, weekly calendar and calendar preferences. The integrated calendar fixture passed all 26 assertions. The integrated discussions fixture verified bounded virtualized rows, preserved drafts and scroll anchoring with up to 10,000 synthetic entries. No live-account profile was opened.
- Vite and NSIS completed successfully. Packaged JS, CSS and native binaries matched fresh files; the original Heart binary SHA-256 is `BFA754EB56AC0619363D66184480906A6E9052D0771B1481A55AD5EFBE1D2DF7`. Packaged electron.js and key runtime dependencies are present in ASAR, app version 0.58.0. Isolated `ELECTRON_RUN_AS_NODE=1 --version` returned v24.22.3, exit 0.
- Installer `Anytype-Integration-0.58.0-x64.exe`, 269,932,109 bytes, SHA-256 `79EDCC9EB6C5F6E3407B32DE604C4B0538AEC3FBF174E79D88B4A3715F28866E`. SHA-512 matches `latest.yml`. Local output `_buildtools/desktop-integration-v0.58.0/`. Logs in `windows-dev/.build-tools/integration-*.log`. Test evidence `_buildtools/integration-calendar-results.json` and `_buildtools/integration-discussions-results.json`.

Kanban is the stock view in this build. The object-grouping design and subsequent code live on `feature/kanban-v0.58.0` (`windows-kanban/`). Both worktrees use the existing pinned dependencies through a local node_modules junction and their own ignored generated middleware/service/relations/language files copied from the tested baseline; build tools and official native binaries have the same versions. Update the integration branch with approved feature changes, and merge integration into the dependent feature branch as needed. Local branches have not been pushed.

## Windows x64 v4 · Week planning

Branch `feature/kanban-calendar-v0.58.0`, source `97f6270`, upstream v0.58.0. Build with `bun run build` then `bunx electron-builder --windows --x64 --publish never --config.directories.output=../_buildtools/kanban-calendar-v4 '--config.artifactName=Anytype-Kanban-Calendar-v4-${version}-${arch}.${ext}'` using cached Electron 45.5.0. Both stages exited 0. Installer `Anytype-Kanban-Calendar-v4-0.58.0-x64.exe` SHA-256 `1C46DB1117D7C899026149D69A695D1727AA94A21D2BF89892AFE9C55588554D`. SHA-512 verified against latest.yml. Packaged main.js, style.css and anytypeHelper.exe matched fresh output. Heart SHA-256 `BFA754EB56AC0619363D66184480906A6E9052D0771B1481A55AD5EFBE1D2DF7`. Packaged Electron in Node mode returned v24.22.3, exit 0.

TypeScript, Biome, ESLint and 111 focused tests passed. Full Vitest had 2756 passed, 60 skipped, 102 failed with the same failure names as the baseline. Chromium fixture passed 36 prior assertions and 29 planning assertions with synthetic records, mocked queries and drop callbacks. Provider drag and selection tested separately. Both inline and full Week showed one undated task under two assignees and counted it once. Verified both rails, scroll, date assignment and clearing, persistence after reload and read-only exclusion. No installer execution, live-account GUI session or sync test.

## Windows x64 v5 · Week gestures and group removal

Source `e1902b6` on `feature/kanban-calendar-v0.58.0` (upstream v0.58.0). After `bun run build` and the Electron packaging step, NSIS compression was interrupted. The partial archive was set aside. The following command completed with exit code 0 using the verified unpacked app.

```powershell
bunx electron-builder --windows nsis --x64 --prepackaged ../_buildtools/kanban-calendar-v5/win-unpacked --publish never --config.directories.output=../_buildtools/kanban-calendar-v5 '--config.artifactName=Anytype-Kanban-Calendar-v5-${version}-${arch}.${ext}'
```

Installer `_buildtools/kanban-calendar-v5/Anytype-Kanban-Calendar-v5-0.58.0-x64.exe` (269941712 bytes), SHA-256 `0BBDA074CEB1F984CA7669E9DDF1DA9F8822B2FC0A31615F340CE7A9615C430E`. SHA-512 matched latest.yml. Bundled JS, CSS and Heart matched the build. Heart SHA-256 `BFA754EB56AC0619363D66184480906A6E9052D0771B1481A55AD5EFBE1D2DF7`. Electron Node-mode version check returned v24.22.3, exit 0.

TypeScript, Biome, ESLint, 119 focused tests and 47 fixture assertions passed. A full rerun after a worker timeout had 2765 passing, 60 skipped, 101 failing tests. All failures also occurred in the baseline. Chromium used synthetic data, native marquee and drag start, simulated drop callbacks and separate provider checks. No live sync, account login or installer execution. Multi-card writes are per object and may partially succeed if the service rejects an individual write.

## Windows v8 – ca07937

Built with bun run build and electron-builder --windows --x64 --publish never, using the cached Electron 45.5.0 x64 archive. Installer Anytype-Kanban-Calendar-v8-0.58.0-x64.exe (269939628 bytes) in _buildtools/kanban-calendar-v8. SHA-256 604CA22AEF7A122B0D3C0456A41ECDD75E5DC88E03321F38EB14E8AFD4EA495E. SHA-512 matched latest.yml. Bundled JS, CSS and Heart matched the build. Heart unchanged from v5. Electron Node-mode check v24.22.3 exited 0.

TypeScript, Biome, ESLint and 171 focused tests passed. Full suite recorded 2775 passes, 60 skips and the same 102 failing test names as the baseline. Chromium fixtures covered Week headers, widths, pinned labels, focus and scroll synchronization. Compiled CSS in an isolated fixture showed both 20 px controls inset 6 px from the inner right edge. Overlapping corner variants are design studies only. No installation, account access or live performance measurements.

## Windows v9 – 4192ac6

Same build commands as v8, output directory _buildtools/kanban-calendar-v9. Installer Anytype-Kanban-Calendar-v9-0.58.0-x64.exe (269939565 bytes). SHA-256 FD98849CE6313A2FC4271949A971A1F254709FF355156E4103B654530303EF20. SHA-512 matched latest.yml. Bundled CSS matched the tested build. Bundled main.js and Heart matched v8. Electron Node-mode check v24.22.3 exited 0.

X08. Six Chromium measurements with production CSS in isolated fixtures gave 6 px top and right insets for 20 px controls. 118 focused tests passed. Full suite recorded 2775 passes, 60 skips and the same 102 failing test names as the baseline. No installation or account access.
