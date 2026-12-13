# Smart Wallpaper Manager

Use Smart Wallpaper Manager to review images, organize them by tag and choose what goes on each Windows display. The library stays on your PC. Tagging by hand works without a model.

![Gallery with Amber Pass approved and five landscapes pending review](docs/screenshots/gallery.jpg)

[Run locally](#run-locally) | [Architecture](docs/ARCHITECTURE.md) | [Third-party notices](THIRD_PARTY_NOTICES.md)

## Why I built it

I kept a folder of artwork and a separate wallpaper playlist. Every time I reorganized the folder, I had to update the playlist too. Now I can tag a landscape once and use that tag both to find it and to put it in rotation.

| Inspect the original | Review in the Inbox |
| --- | --- |
| [![Lavender Peak in portrait orientation](docs/screenshots/original.jpg)](docs/screenshots/original.jpg) | [![Coral Archipelago with a rating and tags selected](docs/screenshots/inbox.jpg)](docs/screenshots/inbox.jpg) |
| Filter by orientation and open an image at full resolution. | Rate, tag and approve an image without changing the desktop. |

| Choose a display | Set a rotation rule |
| --- | --- |
| [![Display choices for Amber Pass](docs/screenshots/wallpaper.jpg)](docs/screenshots/wallpaper.jpg) | [![Interval rule with Landscapes included and Portrait excluded](docs/screenshots/automation.jpg)](docs/screenshots/automation.jpg) |
| Set an approved still on one monitor or all displays. | Include the Landscapes tag and exclude Portrait for a wide display. |

## How it works

- **Import.** Drop files or select a folder. Rust hashes each file to catch duplicates, creates a thumbnail and encrypts the original in the vault. SQLite stores the library metadata.
- **Browse.** The React gallery loads thumbnails for nearby rows. Opening an original asks Rust to decrypt it. Images that share a tag and a chapter appear together in Collections.
- **Review.** New imports stay out of rotation until you approve them in the Inbox. Safe Mode starts locked and hides sensitive items. Unlocking allows manual use of those items. Automatic rotation always skips them.
- **Rotate.** The tray worker checks rules once a minute. Rules can match intervals, times of day, hour ranges or running applications. Excluded tags take priority. The worker prefers images that match each display's orientation.

## Run locally

Use Windows x64 with WebView2, Visual Studio C++ Build Tools, a Windows SDK, stable Rust for MSVC, Node.js 24 and npm. The first build downloads packages and native runtime files.

From the repository root, run these commands in PowerShell to start the Tauri app with **desktop changes blocked**.

```powershell
npm ci
$env:SWM_PREVIEW_NO_WALLPAPER = '1'
npm run tauri dev
```

Closing the window leaves the worker running. Use **Quit** in the tray to stop it. To allow wallpaper changes, quit and start the app from a shell where `SWM_PREVIEW_NO_WALLPAPER` is unset.

### Try the demo

1. In **Import**, select **Add six demo landscapes** to populate an empty library with the [sample images](demo/README.md).
2. In **Gallery**, filter for portraits and open *Lavender Peak*. Switch to **Collections** to see the *Horizon* chapter.
3. In **Inbox**, rate and approve *Amber Pass*. Open it in **Gallery** to see the display options.
4. In **Automations**, create an interval rule that includes `Landscapes` and excludes `Portrait`. New rules start disabled. Enabled rules resume on launch.

### Tests and build

Quit the development session, then run these checks from the repository root.

```powershell
$env:SWM_PREVIEW_NO_WALLPAPER = '1'
npm run typecheck
npm run lint
npm test
npm run build
Push-Location src-tauri
cargo fmt --check
cargo check --locked
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
Pop-Location
npm run tauri build -- --no-bundle
```

The last command builds `src-tauri\target\release\swm-public-preview.exe`. Keep the native runtime files, including `DirectML.dll`, beside the executable.

## Optional local tagging

Place a WD14 `model.onnx` and its matching `selected_tags.csv` in `%APPDATA%\app.swm.publicpreview\ai_models\`. Restart the app, check the file status in **Import**, then choose **Suggest tags locally** in **Inbox**.

The model should accept 448 x 448 BGR images in NHWC order with values from 0 to 255. The CSV needs `tag_id,name,category,count` columns in model output order. The app uses the content rating for filtering even if you skip the suggested tags.

## Known limitations

- Vault originals use AES-256-GCM. The `.key` file sits alongside the vault. Metadata, thumbnails and active desktop copies stay unencrypted. Keep separate copies of your originals.
- The Safe Mode password only controls the interface for the current session. Locking leaves the current wallpaper in place.
- Setting wallpaper requires Windows and `IDesktopWallpaper`.
- Video previews need FFmpeg for frame extraction and depend on WebView2 codecs for playback. Only still images can be wallpapers.
- Removing an item hides it but keeps its files and duplicate record. There is no restore option, and importing the same content again will skip it.
