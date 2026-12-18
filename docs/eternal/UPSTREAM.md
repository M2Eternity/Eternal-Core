# Keeping Eternal Aster up to date with upstream Aster

Upstream: https://github.com/LoZazaMastro/Aster (GPL-3.0-or-later).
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
2. **Build check** (`.github/workflows/build-check.yml`): on a clean merge it builds the merged
   result on Windows (frontend + Rust, no installer) and comments the result on the PR.
3. **Review the PR.** Clean: press **Create a merge commit** (never squash or rebase).
   Conflicts: resolve locally (below), push `eternal`, and the PR closes itself as merged.
4. **UI Tour on the TV** with the merged build, then review every page as usual.
5. **Release** through the normal release pipeline. Never push tags by hand.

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
- `src-tauri/src/aster_update.rs`: `REPOSITORY` points at `crate::eternal::UPDATE_REPOSITORY`.
- `src-tauri/setup/Setup.cs`: the registry key the installer reads its previous folder from.

`src/App.tsx` (tabs) and lib.rs's `generate_handler!` list are upstream's busiest spots. Don't add
to them: Eternal commands go on the `eternal` plugin, see LAYOUT.md.

## Known limits

- The workflow token can't push commits that change files in `.github/workflows`. If upstream ever
  adds workflows, the sync fails with a clear error; do that merge locally.
- Upstream's installer bundles a Cemu build made on the maintainer's PC
  (`../../work/package-resources/CemuReady-2.6`), which isn't published. The build check uses an
  empty placeholder; a full installer build needs that folder or the Cemu resource removed.
- `src-tauri/resources/aster-ffmpeg.exe` is stored with Git LFS upstream. For an installer build,
  fetch it with `git lfs fetch upstream && git lfs checkout`.
