# Keystroke

Press one key and fall inside the computer: through the pixels, the browser, the operating
system, the processor and its wiring, down to one transistor that switches for your letter.

It is a plain static site with no build step. From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

- `src/main.js` runs the camera, the timing and the controls. Its `SHOT` tables set how the shot
  changes with depth.
- `src/letter.js` works out everything about the pressed key: outline, pixels, key number, bits.
- `src/stages/` holds the eight layers. Each is 30 times smaller than the one above it.
- `src/story.js` has the words; `src/audio.js` makes the sound; `src/post.js` is the lens.
- Open `index.html?still` and call `keystroke.at(4, 'k')` in the console to draw a single moment.

Three.js (MIT) is in `vendor/` and the National Park typeface (OFL) is in `fonts/`.
