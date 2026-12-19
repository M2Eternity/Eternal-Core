# Core versions and Marks

Core counts its own versions, starting at **1.0.0 = Core Mark 1** (19 Dec 2026), independent of
Aster's. The version lives in `package.json` (Tauri and the installer read it from there).
**The Mark number is the major version**: 1.x.y is Mark 1, 2.x.y is Mark 2.

| Bump | When |
|---|---|
| **Major (next Mark)** | A full visual or shell redesign; anything that breaks settings or data or needs a reinstall; a new built-in pillar (e.g. Forge or Jarvis inside Core). |
| **Minor** | New features or screens, and every upstream Aster merge. |
| **Patch** | Fixes only. |

Rules:
- Bundle work into fewer, larger releases; one or two small fixes don't get a build of their own.
- Each release's notes name the Aster version it is based on; UPSTREAM.md keeps the table.
- Releases go through the release workflow only. Never push tags by hand.
- The in-app updater reads this repo's latest GitHub release and installs its `*Setup*.exe`,
  so a release must carry `Core-Setup.exe`.
