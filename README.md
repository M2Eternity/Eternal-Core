<div align="center">
<img src="src/eternal/brand/core-orb-hero-256.png" width="128" alt="">

# Core

</div>

Core is a program for Windows that turns a PC into a console for the TV. It is made to be used from the couch, with a controller.

**Core is based on [Aster](https://github.com/LoZazaMastro/Aster) by LoZazaMastro.** It is a changed version, with its own name, logo and features, and it isn't made or supported by Aster's author. If you want the original, get Aster from its own page.

## What it does

- **Your games in one library.** Steam, Xbox, Epic Games, GOG, Amazon, EA, Ubisoft and Battle.net, and the emulators on the PC.
- **A Control Center over any game.** Sound, screen, friends, music and performance, with the game waiting behind it.
- **Controllers.** Many kinds of controller work in the menus and in games, with their own pictures and button names.
- **Emulation.** Console pages, updates for the emulators, saves kept safe, achievements from RetroAchievements, and a RomM server if you have one.
- **Music, films and live TV.** YouTube Music, Stremio, your own files and your own channel list.
- **A second screen.** A monitor beside the TV can show the time, the song, friends, a guide or your achievements.

Some of these need an account with the service they use. Core keeps sign-ins on the PC.

## Install

1. Open [Releases](https://github.com/M2Eternity/Eternal-Core/releases/latest) and download `Core-Setup.exe`.
2. Run it. The installer isn't signed, so Windows may warn you first.
3. Core opens, and a short setup follows.

Core updates itself from the same page. It needs 64-bit Windows 11 or Windows 10.

## Build it yourself

You need Node.js, Rust and the Visual Studio build tools.

```
npm ci
npm test
npm run tauri build
```

The release workflow in [`.github/workflows`](.github/workflows) shows each step. Notes for developers are in [`docs/eternal`](docs/eternal).

## License

Core is free software under the [GNU General Public License, version 3 or later](LICENSE), as Aster is. This repository holds its complete source code.

Based on Aster by LoZazaMastro, https://github.com/LoZazaMastro/Aster

Aster is © 2026 LoZazaMastro. Its notice and the terms that come with it are in [NOTICE.md](NOTICE.md). Aster is itself a changed version of [Mantel](https://github.com/jarto666/mantel) by jarto666. Everything else Core uses is listed in [CREDITS.md](CREDITS.md) and [docs/eternal/CREDITS.md](docs/eternal/CREDITS.md), each part under its own license.

Core is changed from Aster: the names and logos "Aster" and "Aster Vision" belong to LoZazaMastro, and the names and pictures of games, stores and services belong to their owners.
