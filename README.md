# BeatLy

Turns an MP3 or FLAC into a drum style (`.sty`) for Yamaha arranger keyboards. Runs on Windows and Mac, and works offline. Made by RiCreative.

![BeatLy with a song open](docs/screen.png)

## Use it

1. Open a song. BeatLy finds the tempo and the drums, and fills Intro A to C, Main A to D, the fills, Break and Ending A to C.
2. Play it next to the song and fix what's off. Click or drag to draw hits, scroll on a hit for loudness, right-click to remove it or to switch between straight and triplet.
3. Save the style to a USB stick and open it on the keyboard.

| Key | Does |
|---|---|
| Space | Play or stop |
| 1 to 4, Shift+1 to 4 | Main A to D, Fill A to D |
| X | Swap this part for another from the song |
| [ and ] | Take the drums from an earlier or later bar |
| + and − | Tempo |
| Ctrl/⌘ O, S, Z, C, V | Open, save, undo, copy, paste |
| Alt or F10 | Menus (Windows) |
| F1 | All shortcuts |

The panels on both sides can be hidden or dragged wider. Right-click a song, a section or a drum for more.

Styles use Yamaha's SFF1 format. The kick goes on Rhythm 2 (channel 10) and the other drums on Rhythm 1 (channel 9). Click the 1 or 2 beside a drum to move it. Styles have been tried on a real Yamaha, and the drums sounded right.

## More

- **Swap (X).** Tries another intro, fill, beat, break or ending from the same song.
- **8 bars.** Main A to D have 8 bars: the song's own, one after the other, while the same beat goes on there, and the pattern again where it doesn't. − and + above the drums make a main part, intro or ending shorter or longer, up to 8 bars. In an opened style the file sets the length.
- **Intros and endings.** Main A, B and C each have their own, up to 8 bars long. Intro A and Ending A are the song's own when it has them. B and C are made from the beat and roll of their main part: 4 bars for B, 8 for C.
- **Beats.** 2/4 to 7/4, 5/8, 6/8, 7/8 and 9/8. BeatLy picks one, and you can change it.
- **Changing tempo.** Songs that speed up, slow down or jump to another tempo are followed. A strip under the song shows where it is slow and where it is fast. The style gets one tempo, the fast one; change it on the keyboard while you play.
- **Chimes.** Songs slower than 70 open with one sweep of chimes, longer the slower the song.
- **Swing.** A swung or shuffled song keeps its swing, in playback and in the style. Everything is still in time.
- **Straight and triplet.** BeatLy hears both in one song. Parts and drums can each have their own feel, even in the same beat. **Straight** and **Triplet**, under Timing, set the section that is open, and **Feel by part** sets several at once, and BeatLy listens to the song there again in that feel. Right-click a beat to switch only that beat, or the drum's whole row. Opening a style finds them too.
- **Percussion.** Congas, bongos, cowbell, shaker, clap and rim get rows of their own when a song has them. Press + Drum to add any of them, or timbales and tambourine, yourself.
- **Kit and Sounds.** BeatLy picks the keyboard kit, snare and toms closest to the song. Change any of them, and playback follows.
- **Exact or Creative.** Exact is the song's own beat. Creative plays that beat as a skilled drummer would: strong and light hits, soft snare touches where the song has faint ones, hats that open, and rolls that lead into the next part. The kick pattern, the congas and the tempo stay the song's. Each keeps its own edits.
- **The song's own beat.** Main A plays the snare if the song does there, and the rim if not. Every part has a kick, so it can be muted with Rhythm 2 on the keyboard. Exact adds no snare the song doesn't have.
- **Two kits, and a third.** The kick has Rhythm 2 to itself and everything else plays on Rhythm 1, each with its own kit. A drum borrowed from a third kit gets a part of its own (channel 16), which the keyboard plays while a chord is held.
- **Drum voices.** Under Sounds, tap a kit or a drum's sound to see them all: the PSR-SX600's drum kits and its African, Latin, Cuban, Indian and Chinese ones. Any drum can play any sound of any kit, such as finger snaps for the snare, and keeps its pattern. Tap a sound to hear it. BeatLy plays its own recordings, close to the keyboard's; over USB you hear the keyboard's.
- **Copy to.** The arrow beside a drum copies it to any other parts, or all of them. Right-click a section to copy all its drums.
- **Glass.** A tapped glass, from the keyboard's Analog T8 kit. It has a part of its own, heard while a chord is held.
- **Change a drum.** The same arrow turns it into another, such as a conga into chimes, in every section. Its hits stay the same.
- **Fills.** Rolls come from the song. When it has none that work, BeatLy makes one in its style. Every roll ends in a cymbal on the next one.
- **One drum's volume.** The slider beside each drum makes it softer or louder in every section, in playback and in the style. Double-click it for 100%.
- **Volume.** Sets how loud the drums sit on the keyboard. Open a style made for your keyboard and press Match to copy its level.
- **Open a style.** A `.sty` opens too. Change its drums and save: everything else in the file stays as it was.
- **Several songs.** Open many at once, then Save all.
- **Keyboard.** Connect the keyboard by USB to hear the beat with its own drum sounds.
- **Eye button.** Walks through the hits BeatLy wasn't sure of. Your answers help with songs that use much the same drums, on this computer only.
- **Build A to D.** Makes Main A to D grow from light to full.
- **Star.** Keeps a beat to use in any other song.
- **Updates.** The Windows and Mac programs fetch new versions by themselves and change over when you close them. The version number at the bottom right opens Updates, which shows progress and what changed.

## Work on it

[docs/DEVELOPING.md](docs/DEVELOPING.md) has the full guide: setup, where things are, common changes, tests and releases.

```
npm install
npm start            # run it
npm test             # check the beat finder and the style writer
npm run package      # make the program for this computer
```

- `src/engine.js` finds the beat, the drums and the song's parts.
- `src/model.js` holds what it has learned about drum sounds.
- `src/drums.js` holds the recorded snares and toms you hear in BeatLy, from MuseScore General (MIT licence).
- `src/sty.js` writes the style file, `src/open.js` reads one.
- `src/app.html`, `src/app.js`, `src/icons.js` are the screen, and `src/window.js` its menus, panels and status bar.
- `desktop/` is the Windows and Mac program. Write what changed at the top of `CHANGES.md`. A new version number in both `package.json` files, pushed to main, becomes a release that installed copies pick up.

The icons come from the Notely design system. BeatLy learned drum sounds from the [Expanded Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/e-gmd) by Google Magenta (CC BY 4.0), and from the open drum kits and percussion that come with Hydrogen, LMMS, Sonic Pi, MuseScore, FreePats, Csound and the OPL-3 sound set. It practised African rhythms on songs made for that, not on commercial recordings. It learned congas under a full band from the congas of [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) by Versilian Studios (CC0). It learned to pick snares out of a band with music by Kevin MacLeod ([incompetech.com](https://incompetech.com), CC BY 4.0) played over the drums.
