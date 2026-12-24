# Keystroke

Press one key on a sunlit desk and fall inside the computer: into the monitor, through its pixels,
the browser, the operating system, the processor and its wiring, down to one transistor that
switches for your letter, and the silicon atoms it is made of.

It is a plain static site with no build step. From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

- `src/main.js` runs the camera, the timing, the impacts and the controls.
- `src/shot.js` holds the shot list: how camera, light, fog and colour change with depth.
- `src/letter.js` works out everything about the pressed key: outline, pixels, key number, bits.
- `src/stages/` holds the eight models. Each is 30 times smaller than the one above it. A stage can
  offer `hover`, `grab`, `drag` and `release` to react to the pointer.
- `src/burst.js` breaks the surfaces we fall through, and draws the dust.
- `src/story.js` has the words, `src/audio.js` plays the score, `src/post.js` is the lens.
- Open `index.html?still` and call `keystroke.at(4, 'k')` in the console to draw a single moment.

Three.js (MIT) is in `vendor/`, the National Park typeface (OFL) is in `fonts/`, and the reflections
in `src/hdri.js` come from Poly Haven (CC0). Sound credits are in `audio/CREDITS.md`.
