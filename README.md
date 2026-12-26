# BeatLy

Turns an MP3 or FLAC into a drum style (`.sty`) for Yamaha arranger keyboards. Runs on Windows and Mac, and works offline.

## Use it

1. Open a song. BeatLy finds the tempo and the drums, and fills Intro, Main A to D, the fills, Break and Ending.
2. Play it next to the song and fix what's off. Click or drag to draw hits, scroll on a hit for loudness, right-click to remove it.
3. Save the style to a USB stick and open it on the keyboard.

| Key | Does |
|---|---|
| Space | Play or stop |
| 1 to 4, Shift+1 to 4 | Main A to D, Fill A to D |
| [ and ] | Take the drums from an earlier or later bar |
| + and − | Tempo |
| Ctrl/⌘ O, S, Z, C, V | Open, save, undo, copy, paste |

Styles use Yamaha's SFF1 format, with drums on channel 10. They have not been tried on a real keyboard yet.

## Work on it

```
npm install
npm start            # run it
npm test             # check the beat finder and the style writer
npm run package      # make the program for this computer
```

- `src/engine.js` finds the beat and the drums.
- `src/sty.js` writes the style file.
- `src/app.html`, `src/app.js`, `src/icons.js` are the screen.
- `desktop/` is the Windows and Mac program.

Poppins is used under the SIL Open Font License. The icons come from the Notely design system.
