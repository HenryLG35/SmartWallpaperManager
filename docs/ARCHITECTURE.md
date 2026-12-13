# Architecture and data flow

## Boundaries

Native paths below are relative to `src-tauri/src`.

| Location | Responsibility |
| --- | --- |
| `src/app` and `src/features` | React routes, desktop shell, review, browsing and automation controls |
| `src/hooks`, `src/types` and `src/lib/tauri` | Shared view state, serialized edits, command payloads and typed calls |
| `commands/` and `lib.rs` | Tauri handlers, registration, window lifecycle and tray |
| `db.rs`, `library/` and `sync/` | SQLite schema, transactions, snapshots and persistence contracts |
| `import.rs` and `media/` | Hashing, managed storage, thumbnails, video frames and original media protocol |
| `ai/` | Local ONNX session, preprocessing, scoring and label mapping |
| `automation/`, `daemon.rs`, `wallpaper/` and `os/` | Rules, candidate selection, eligibility checks and Windows COM |

## From import to desktop

1. Rust hashes each selected file or embedded sample. For new content it creates a thumbnail, encrypts the original and inserts a pending record in SQLite. Only the importer can register a file.
2. The gallery mounts rows near the viewport and loads cached PNGs. Opening an original uses the `vault-img` protocol. Rust resolves the filename inside the vault and decrypts the file.
3. The Inbox saves ratings, tags and review decisions. Assignments with a shared tag and chapter form a collection. The reader resolves the current page against visible assignments and closes if that page disappears. Optional WD14 ratings affect filtering independently of accepted tags.
4. Every minute the worker combines tag filters from matching rules. Exclusions win. It prefers the display's orientation and tries both orientations if needed.
5. Manual and automatic changes require an approved, undeleted still image. Safe Mode blocks manual use of sensitive items while locked. Rotation always excludes them. Pause applies only to rotation. Tests and `SWM_PREVIEW_NO_WALLPAPER=1` block desktop changes.
6. The Windows adapter writes a plaintext working copy and calls `IDesktopWallpaper`. Closing the window leaves the worker in the tray. **Quit** stops it.

## Local storage

| Location | Contents |
| --- | --- |
| `%APPDATA%\app.swm.publicpreview\` | `wallpapers.sqlite3`, `.rules.json`, `.key`, `vault\`, `.thumbnails\` and optional `ai_models\` |
| `%LOCALAPPDATA%\app.swm.publicpreview\desktop\` | Plaintext wallpaper copies for Windows |
| React session | UI password, display effects and theater filter. These reset on reload. |
| Native process | Safe Mode revision and automation pause. The renderer requests a lock on startup and reload. |
| Windows sign-in registration | Optional startup preference that persists across sessions |

The vault uses AES-256-GCM. Losing `.key` can make originals unreadable. SQLite metadata, thumbnails and active wallpaper copies stay unencrypted. Media processing can leave temporary plaintext files behind if interrupted.

## Import exclusions

File selection, drag and drop, and folder traversal use the same checks. Rust checks ancestors for symlinks and Windows reparse points before resolving paths. It skips links during traversal and stops beyond 32 levels.

- On Windows, skip the roaming and local application data trees.
- Skip `.thumbnails`, `.temp_keyframes` and directories containing `wallpapers.sqlite3`, `.rules.json` or both `.key` and `vault`. Each skipped subtree counts once.
- Skip media filenames beginning with `swm_active` or `swm_preview_active`, ignoring ASCII case.

Matching markers can exclude unrelated folders. Renamed copies and hard links can go undetected. Embedded samples go straight to ingestion.

## Native dispatch and synchronization

Rust owns the Safe Mode flag and revision. The UI hides sensitive items during transitions and after failures, including a five-second timeout. Unlocking requires the session password and the current locked revision. Retry a failed lock before unlocking.

The tray locks in Rust before notifying the window. Even a repeated lock advances the revision, invalidating pending unlocks. The UI checks for newer locks on focus, visibility changes and after unlocking. If tray listener registration fails, unlocking stays disabled until restart.

Before each automatic change, Rust waits up to three seconds for a one-use renderer confirmation matching the current revision. It releases the policy mutex while waiting and skips the change if confirmation expires.

Under the mutex, the worker rechecks the revision, pause state and media record. It reloads rules, samples the clock and running processes, then checks the selected ID against the original selection criteria. Both queries exclude sensitive flags, restricted names and unresolved tag assignments. Manual changes skip scheduling and renderer confirmation.

Rule saves, metadata edits, pause and lock transitions share that mutex through image preparation and Windows dispatch. A lock that arrives during dispatch waits for the call to finish.
