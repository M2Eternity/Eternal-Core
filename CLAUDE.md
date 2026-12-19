# Core (Eternal-Core)

Core by Eternal, a fork of Aster (https://github.com/LoZazaMastro/Aster), GPL-3.0-or-later.

- Work on `eternal` (default branch). `main` is an exact upstream mirror: never commit to it.
- Merge upstream releases, never rebase: docs/eternal/UPSTREAM.md.
- Put new code in `src/eternal/` and `src-tauri/src/eternal/`, keep edits to upstream files to
  single lines, and list any new one under hotspots in UPSTREAM.md: docs/eternal/LAYOUT.md.
- Versions and Marks: docs/eternal/VERSIONING.md.
- Design: follow Aster's lead unless Vonn said otherwise; Gemini shows anything visually new
  before it's final: docs/eternal/DESIGN.md.
- A bug fix that would also help Aster goes on docs/eternal/FOR-ASTER.md as its own clean change,
  with a patch; nothing is sent upstream until Vonn says yes.
- Releases: Claude publishes each build, before Vonn's tour, by pushing `release/vX.Y.Z` (docs/eternal/VERSIONING.md).
- Never commit secrets. Never push tags by hand.
