# Third-party notices

## Frontend

The app loads fonts and icons locally. [package-lock.json](package-lock.json) lists the installed versions.

| Component | License |
| --- | --- |
| Space Grotesk Variable via `@fontsource-variable/space-grotesk` | [SIL Open Font License 1.1](docs/notices/Space-Grotesk.txt) |
| Material Symbols via `material-symbols` | [Apache 2.0](docs/notices/Material-Symbols.txt) |
| React, React DOM, Scheduler, React Router, React Router DOM, cookie, set-cookie-parser | MIT |
| Tauri JavaScript API and dialog plugin | Apache 2.0 or MIT |

## Native components

[Cargo.toml](src-tauri/Cargo.toml) lists the Rust dependencies, including Tauri, rusqlite with bundled SQLite, image, RustCrypto, sysinfo, Windows bindings and `ort`. [Cargo.lock](src-tauri/Cargo.lock) records the full dependency tree. Transitive dependencies under MPL 2.0 include cssparser, cssparser-macros, selectors, dtoa-short and option-ext.

The Windows build uses [ONNX Runtime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) with DirectML and a CPU fallback. WebView2 and FFmpeg are installed separately.

## Optional WD14 model

The app loads model weights and labels from local files. Neither file is bundled. See the [SmilingWolf SwinV2 model card](https://huggingface.co/SmilingWolf/wd-swinv2-tagger-v3) and [local tagging setup](README.md#optional-local-tagging).
