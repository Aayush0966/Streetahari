# AERIS landing page, three directions

Static pages, no build step. Serve this folder and open `index.html`:

```bash
npx serve aeris
```

- `first-light`: scroll film, Everest to Kathmandu
- `wind-tunnel`: airspeed test on ice blue
- `one-day`: scale-model airport on orange

`shared/` holds the 3D stage, airport, aircraft model, fonts and three.js. `tools/` holds the Python scripts that generated the assets. The two `.glb` models and `city.bin` are stored as base64 `.txt`.

Educational simulation, unsuitable for real flight operations. The airline and aircraft are fictional.

Data: contains modified Copernicus Sentinel data 2024–2025; AWS Terrain Tiles; © OpenStreetMap contributors, Overture Maps Foundation. Fonts (Tenor Sans, B612, Archivo, Hind, Mukta digits) are under the SIL Open Font License 1.1. three.js is MIT.

## The landing page

`index.html` with `aeris.js` is the chosen page: it opens inside cloud, plays a 32-second flight to touchdown on its own, then scrolls through the aircraft, the engine and the airport. All sound is synthesised in `shared/sound.js`. The three earlier directions and their chooser are kept in `directions.html`.
