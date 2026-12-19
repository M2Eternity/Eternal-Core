# Keeping Core up to date with upstream Aster

Core (this repo, M2Eternity/Eternal-Core) is a fork of Aster: https://github.com/LoZazaMastro/Aster (GPL-3.0-or-later).
Upstream publishes each release as one squashed commit, so we **merge, never rebase**.

## Branches

| Branch | What it is | Rule |
|---|---|---|
| `main` | Exact mirror of upstream `main` | Never commit here. Only the sync workflow moves it. |
| `eternal` | Our product (default branch) | All Eternal work lands here. |
| `upstream/<tag>` | An upstream release, untouched | Made by the sync workflow as the head of a merge PR. |

Upstream tags are fetched into `refs/upstream-tags/*` and never become tags in this repo.

## The routine

1. **Sync** (`.github/workflows/upstream-sync.yml`, every 6 hours or run by hand):
   fast-forwards `main` to upstream `main`. If upstream has a release tag that `eternal` doesn't
   contain yet, it pushes `upstream/<tag>` and opens a PR **"Merge Aster <tag>"** into `eternal`,
   listing any conflicting files.
2. **Build** (`.github/workflows/build-check.yml`): on a clean merge it builds the merged result
   on Windows, including the MSI and `Core-Setup.exe`, uploads them as the run's
   artifact and comments the result on the PR. The same build runs on every push to `eternal`.
3. **Review the PR.** Clean: press **Create a merge commit** (never squash or rebase).
   Conflicts: resolve locally (below), push `eternal`, and the PR closes itself as merged.
4. **UI Tour on the TV** with the merged build, then review every page as usual.
5. **Release** through the normal release pipeline. Never push tags by hand. An upstream merge is a
   minor version (VERSIONING.md); record the Aster version in the table below and in the notes.

## Aster version each Core build is based on

| Core | Aster |
|---|---|
| 1.0.0 (Mark 1) | 1.0.0 |

## Resolving conflicts locally

One-time setup on the PC that does merges:

```
git remote add upstream https://github.com/LoZazaMastro/Aster.git
git config rerere.enabled true
git config rerere.autoUpdate true
```

Each release:

```
git fetch origin
git checkout eternal
git merge --no-ff origin/upstream/<tag>
# fix conflicts; rerere replays fixes it has seen before
git commit
git push origin eternal
```

rerere keeps its recorded fixes in `.git/rr-cache` on that PC, so do merges from the same clone.

## Where conflicts will happen (hotspots)

Our edits to upstream files are kept to single lines. These are the only places they touch:

- `src-tauri/src/lib.rs`: `mod eternal;` at the top and `.plugin(eternal::init())` in the builder.
  lib.rs changes in almost every upstream release; keep these two lines when resolving.
- `src/main.tsx`: `import "./eternal";` after the stylesheet imports.
- `src/aster.ts`: `DEFAULT_ACCENT` and the first `ACCENTS` entry (crimson).
- `src-tauri/tauri.conf.json`: productName, identifier, window title, publisher.
- `package.json`: `version` is Core's own version (see VERSIONING.md). Upstream bumps it every
  release; always keep ours and note upstream's in the release notes.
- `src-tauri/src/aster_update.rs`: `REPOSITORY` points at `crate::eternal::UPDATE_REPOSITORY`.
- `src-tauri/setup/Setup.cs`: the registry key the installer reads its previous folder from.
- `src-tauri/setup/Build.ps1`: the product name it expects in the MSI.

`src/App.tsx` (tabs) and lib.rs's `generate_handler!` list are upstream's busiest spots. Don't add
to them: Eternal commands go on the `eternal` plugin, see LAYOUT.md.

## Known limits

- The workflow token can't push commits that change files in `.github/workflows`. If upstream ever
  adds workflows, the sync fails with a clear error; do that merge locally.
- Upstream's installer bundles a patched Cemu (`Cemu-Aster-FrameReady`, from
  `../../work/package-resources/CemuReady-2.6`) that its maintainer builds and doesn't publish.
  Core leaves it out: the build puts a note in that folder, and Aster falls back to stock
  Cemu (`cemu_ready.rs`). Wii U games still launch; they just miss upstream's TV-frame patch.
- `src-tauri/resources/aster-ffmpeg.exe` is stored with Git LFS upstream and this repo has no copy.
  The build fetches it from upstream's LFS once per version, checks its SHA-256 and caches it.
  For a local installer build: `git -c lfs.url=https://github.com/LoZazaMastro/Aster.git/info/lfs lfs pull --include=src-tauri/resources/aster-ffmpeg.exe`.
- `src-tauri/setup/Build.ps1` checks the MSI's product name, so it says `Core` (a hotspot).
- The installer's text (Setup.cs, Window.xaml) is rebranded at build time by
  `scripts/eternal/brand_setup.py`, so those files stay as upstream has them. If upstream reshapes
  the installer, the script stops the build rather than ship a half-renamed setup.

## Fixes for Aster

Bug fixes we make that would also help Aster are listed in [FOR-ASTER.md](FOR-ASTER.md), with a
patch each in `for-aster/`. Vonn's rule (19 Dec 2026): set them aside to let Aster's developers know;
nothing goes upstream (issue, PR or message) until he says yes.
