# Contributing to Mantel

Thanks for helping. Bug reports with your handheld model, the store involved and the
log (`%APPDATA%\com.playmantel.launcher\mantel.log`) are the most useful thing you can
send.

## Pull requests

- `npm run dev` runs the UI in a browser with a sample library; most UI work needs nothing
  else. Changes that touch game scanning or launching need a Windows machine to test.
- Keep every screen usable with a controller alone.
- Before opening a PR: `npm run build` and `cargo test --manifest-path src-tauri/Cargo.toml`.

## License of contributions

Aster is licensed under GPL-3.0-or-later. By submitting a contribution you agree that it
is licensed under the same terms, including the ones in [NOTICE.md](NOTICE.md). You keep the
copyright of what you write, and your name goes in [CREDITS.md](CREDITS.md).
