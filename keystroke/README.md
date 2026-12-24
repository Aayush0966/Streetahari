# Keystroke

A realistic room with a computer on the desk. Look around, walk to the window, switch the lamp on,
and type a message. Then take one of two journeys:

- **Fall into a letter.** Into the monitor, through its pixels, the browser, the operating system,
  the processor and its wiring, down to the one transistor that switches for your letter, and the
  silicon atoms it is made of.
- **Send it.** Your words are encrypted in front of you, cross the room by radio, turn to light in a
  thread of glass, and go under the street, through a data centre, along the sea bed and over the
  planet to a phone in the city you choose.

Nothing you type leaves the page. The encryption is real, the sending is acted out.

It is a plain static site with no build step. From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## How it stays smooth

- The light in the room, the street, the data centre and on the last table was worked out in advance
  by a path tracer and saved as pictures (`models/*.webp`). The browser only has to look it up.
- On opening, `src/quality.js` reads what the device says about itself, times the real picture on
  it, and picks Low, Medium, High or Ultra. It keeps watching: if frames start to slip it lowers the
  sharpness first and the effects second. All of it can be changed under Settings.
- Shaders are built and textures sent to the graphics card before they are needed.

## The code

- `src/main.js` runs the camera, the two journeys, the impacts and the controls.
- `src/stages/room.js` is the room, the monitor's page and everything you can touch there.
- `src/stages/` also holds the seven stages of the fall. Each is 30 times smaller than the one above.
- `src/send/` holds the other journey: `send.js` is its script, and each place has its own file.
- `src/baked.js` loads the sets and lights them from the saved light.
- `src/shot.js` is the shot list of the fall, `src/story.js` its words, `src/letter.js` works out
  everything about a letter, `src/burst.js` breaks the surfaces we fall through.
- `src/audio.js` plays the score, `src/post.js` is the lens.
- Open `index.html?still` and call `keystroke.at('fall', 4, 'k')`, `keystroke.at('send', 6, 'Hello')`
  or `keystroke.at('room', 'window')` in the console to draw a single moment.

## The sets

The scripts in `art/` build the sets in Blender and bake their light. They need Python with `bpy`,
`numpy`, `pillow` and `pyoidn`, and `art/sources/` with checkouts of `KhronosGroup/glTF-Sample-Assets`
and `mrdoob/three.js`. Run one with `quick` for a fast preview or with nothing for the final light,
then pack it:

```bash
python art/room.py
```

```bash
node art/pack.mjs room
```

## Credits

Models and pictures are listed in `models/CREDITS.md`, sounds in `audio/CREDITS.md`. Three.js (MIT) is
in `vendor/`, the National Park typeface (OFL) is in `fonts/`.
