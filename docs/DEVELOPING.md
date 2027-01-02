# Working on BeatLy

Everything needed to change, test and release BeatLy from a fresh copy of this repository. What is not in it is listed at the end.

## Set up

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22, the version the release build uses.

```
git clone https://github.com/thegr8ric/BeatLy
cd BeatLy
npm ci
npm start
```

`npm start` builds the page and opens it in a window. After a change in `src/`, close it and run `npm start` again. `npm run build` also writes `BeatLy.html`, a single file that opens in Chrome or Edge. Updates only work in the installed program.

## How it fits together

There is no framework and no bundler. `build.js` puts every file in `src/` into one page, in a fixed order, and writes `BeatLy.html` and `desktop/app/index.html`. Both are made by the build, so never edit them. A new file in `src/` needs a line in `build.js` and a place in `src/app.html`.

A song goes through these steps:

1. `app.js` reads the MP3 or FLAC and hands the sound to a worker.
2. `engine.js` finds the tempo and the hits, using what `model.js` has learned, then picks the bars for each section.
3. `drummer.js` makes the Creative version of those sections.
4. `app.js` shows them in the grid, plays them with the recordings in `drums.js`, and keeps songs and edits on the computer.
5. `sty.js` writes the style file. `open.js` reads one, and changes only the drums when it is saved again.

| File | What is in it |
|---|---|
| `src/app.html` | The page and all its styling. Colours are at the top, under `:root` |
| `src/app.js` | The editor: songs, grid, playback, undo, saving |
| `src/window.js` | Menus, right-click menus, side panels, Shortcuts, Updates, status bar |
| `src/icons.js` | Every icon, as SVG |
| `src/engine.js` | Beat, drums, sections and their lengths |
| `src/model.js` | Learned numbers, made by training. Not for editing by hand |
| `src/drummer.js` | The Creative drummer |
| `src/kits.js` | Which sound is on each key of the PSR-SX600's kits |
| `src/drums.js` | The recorded drums, as text, with their licences |
| `src/sty.js`, `src/open.js` | Writing and reading style files |
| `desktop/app/main.js` | The program's window, Mac menu, save dialogs |
| `desktop/app/preload.js` | The few things the page may ask the program to do |
| `desktop/app/updater.js` | Finds, checks and installs new versions from GitHub |
| `desktop/package.mjs`, `desktop/installer.nsi` | The program, and the Windows installer |
| `.github/workflows/build.yml` | Tests, builds and releases on GitHub |

## Common changes

- **Words, buttons, layout.** `src/app.html`. Buttons get their action in `src/app.js`. The credit, "Made by RiCreative", is there twice: on the first screen (`#drop`) and in the settings panel (`#outbox`).
- **A menu item.** `MENUS` in `src/window.js` for Windows, and `menu()` in `desktop/app/main.js` for the Mac.
- **A shortcut.** The key handler in `src/app.js`, the list `KEYS` in `src/window.js`, and the table in the README.
- **A drum.** Its row and loudness in `engine.js`, its name in `app.js`, its icon in `icons.js`, its keys in `sty.js` and `open.js`, and a recording in `drums.js`. Commit `e73252f`, which added glass, shows all of it.
- **Length of parts.** `MOST` in `src/engine.js` is the most bars a part can have. `long` fills the Mains, and `ends` makes the intros and endings.
- **The program's icon.** `desktop/app/icon.png`, `desktop/icon.ico` and `desktop/icon.icns`, and `Logo` in `src/icons.js`.

Songs people already have must keep opening with their edits. When the shape of a saved song changes, fill in what is missing in `whole` or `ended` in `src/app.js`, as was done for the longer Mains.

## Test

```
npm test                                        # engine and style files, about 2 minutes
npm run package                                 # the program for this computer, in dist/
npm run test:app -- <path to the program>       # opens it, and clicks through it with the two test songs
```

The program is at `dist/BeatLy-win32-x64/BeatLy.exe` on Windows and `dist/BeatLy-darwin-arm64/BeatLy.app/Contents/MacOS/BeatLy` on a newer Mac (`darwin-x64` on an Intel one). On Linux without a screen, put `xvfb-run -a` in front.

`test/song.flac` and `test/song.mp3` are the songs the tests open. GitHub runs all of this on Windows and Mac for every push, and also tests the installer and the updates. Each run keeps its installers and a screenshot for download, so a change can be tried before it is released.

Tests can't say whether a style sounds right. Load one on the keyboard after changing `sty.js`, `open.js` or `kits.js`. [example.sty](example.sty) is a style BeatLy made from `test/song.flac`, with all 15 sections.

## Release

Installed copies update themselves, so a release reaches everyone.

1. Put the new version number in `package.json` and `desktop/app/package.json`, then run `npm install` to bring `package-lock.json` along.
2. Add `## <version>` at the top of `CHANGES.md`, with a line starting with `- ` for each change. These lines are the release notes, and BeatLy shows them under Help, Updates.
3. Open a pull request, and wait for the Windows and Mac checks.
4. Merge it to `main`. GitHub builds again and publishes the release with its three files.

Without a new version number, a merge to `main` releases nothing. To take a release back, release a higher number with the old code: BeatLy never goes back to a lower one. Don't rename the three release files, because installed copies look for them by name.

## Keys and passwords

There are none. GitHub gives the release job its own short-lived access. The Mac app has no Apple Developer signature and the Windows installer has no certificate, so both systems may warn when BeatLy is first installed. Getting rid of that takes a paid certificate from Apple and one for Windows. Keep those in the repository's GitHub secrets, never in a file here. This repository is public.

## Not in this repository

- **The training programs and sounds behind `src/model.js`.** They were never committed. BeatLy builds, runs and can be changed without them, but teaching it to hear drums better by training means writing that part again. The README names the sounds it learned from. The numbers and limits that decide what counts as a hit are in `engine.js` (`CH`) and can be changed without training.
- **The original recordings behind `src/drums.js`.** They come from the sound sets named at the top of that file.
