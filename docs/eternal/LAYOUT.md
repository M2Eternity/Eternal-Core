# Where Eternal's code goes

Everything Eternal adds lives in our own folders, so upstream merges stay clean.

| Folder | What goes there |
|---|---|
| `src/eternal/` | Frontend: `index.ts` (loaded by one import in `src/main.tsx`), `theme.css`, and one subfolder per feature (`forge/`, `romm/`, …). |
| `src-tauri/src/eternal/` | Rust: `mod.rs` (identity constants and the `eternal` Tauri plugin) and one module per feature. |
| `src-tauri/capabilities/eternal.json` | Permissions for the `eternal` plugin's commands (create with the first command). |
| `docs/eternal/` | Our docs. |

## Theme

`src/eternal/theme.css` re-points Aster's tokens from `src/design/tokens.css`; never edit tokens.css.
Today it sets the crimson accent (#E0314A) and the AMOLED black canvas (#000000) for the dark theme.
The accent default itself is `DEFAULT_ACCENT` in `src/aster.ts`, because App.tsx writes the user's
accent to `:root` inline. Gunmetal (#23282E) for rest, the focus treatment, the starfield and brand
marks are the reskin's next steps.

## Rust commands

New commands go on the `eternal` plugin in `src-tauri/src/eternal/mod.rs`, never in lib.rs's
`generate_handler!` list. Adding the first one:

1. list it in the plugin's `invoke_handler`,
2. declare it in `build.rs` with `tauri_build::InlinedPlugin` for "eternal",
3. allow it in `src-tauri/capabilities/eternal.json`,
4. call it as `invoke("plugin:eternal|<command>")`.

## New screens

Aster's tabs are declared in `src/App.tsx`. When the first Eternal screen lands, add one hook there
that appends the tabs exported from `src/eternal/`, and list it under hotspots in UPSTREAM.md.

## Fork identity

| What | Upstream | Eternal |
|---|---|---|
| Product name / window title | Aster | Eternal Aster |
| Identifier | com.lozazamastro.aster | com.m2eternity.aster |
| Publisher | LoZazaMastro | Eternal |
| Updater repository | LoZazaMastro/Aster | M2ljay/Eternal-Aster (`UPDATE_REPOSITORY`) |
| Data folder | `%LOCALAPPDATA%\Aster` | unchanged, shared with upstream Aster |
| Install folder | `Program Files\Aster` | unchanged |

The data folder, install folder, installer text and the two named mutexes
(`LoZazaMastro.Aster.SignInLauncher`, `LoZazaMastro.Aster.WindowsUpdateInstall`) still match
upstream, so Eternal Aster replaces Aster on a PC rather than sitting beside it.
When the repos move to the M2Eternity org, change `UPDATE_REPOSITORY`.
