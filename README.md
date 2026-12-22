<div align="center">

# Streetahari

### Itahari, alive in your browser.

A living, explorable 3D copy of **Itahari, Nepal** — real streets, real building
footprints, real heights — rebuilt in a local Terai style and rendered in real time
with Three.js. No install, no download. Open the link and you're standing at the chowk.

**[▶ streetahari.vercel.app](https://streetahari.lowkeybuilds.dev)**

[![CI](https://github.com/Aayush0966/Streetahari/actions/workflows/ci.yml/badge.svg)](https://github.com/Aayush0966/Streetahari/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

![Streetahari — Itahari Chowk and the streets around it, rendered in 3D](docs/screenshot.jpg)

</div>

---

> [!WARNING]
> **Work in progress:** Streetahari is not complete yet. There are still many
> known issues, rough edges and missing pieces, and they will be fixed over
> time. Expect things to change, break and improve as the project grows.
>
> **Contributions are welcome.** Anyone can contribute — fix an issue, improve
> the city, or open a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md)
> to get started.

## What you're looking at

Itahari Chowk is where the Mahendra Highway meets the Koshi Highway, and it's the
heart of this build: one paved junction wrapped around a hand-modelled monument,
ringed by the shop rows, hoardings, median fences, zebra crossings and signboards
you'd actually see standing there.

Everything around it is data, not decoration:

- **Real footprints** — buildings and roads from OpenStreetMap and Overture Maps,
  merged and deduplicated in an offline Python pipeline.
- **Real heights** — measured per building from Google Open Buildings 2.5D, with
  every height tagged by where it came from. No guessing dressed up as fact.
- **Local look** — procedural facades by archetype: shophouse rolling shutters under
  signboards on the highways, balcony grilles on houses, glazing on the modern
  blocks, and rooftops with stair towers, black water tanks, solar heaters and
  rebar stubs, the way Terai roofs actually look.
- **Named landmarks** — the places people know, hand-curated with English and
  Nepali names, each backed by an evidence note. Public places only; private
  homes are never labelled.
- **Facade atlas** — hero buildings carry their own painted facades from a single
  texture atlas, picked per wall in the shader. Zero extra draw calls.
- **Live sky** — a real sun and moon over Itahari, daylight that follows the
  actual time, night lights after dark, and the Himalaya on the skyline.
- **Street life** — medians, hoardings, trees, poles with sagging wires and parked
  motorbikes, placed deterministically so the street looks the same on every load.
- **Moving traffic** — motorbikes, tempos, cars, microbuses and buses keep to the left,
  queue at the signals, circle the chowk clockwise and brake for you. People walk
  the pavements and cross on the green man. Where they go is simulated, not recorded.

The whole Phase 0 area renders in about 350 draw calls. Picture quality adapts to the
device: phones skip the heavy effects, and a computer that struggles steps down by itself.

## Getting around

Four ways to see the city, on the bar at the bottom or keys `1` to `4`:

| Mode     | Mouse and keyboard                                                                                                                          | Touch                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Fly**  | Drag to turn, right-drag or `W A S D` to move, scroll or `R` / `F` to zoom, `Q` / `E` to turn. Double-click a street to land there          | One finger turns, two fingers move and zoom. Double-tap a street to land |
| **Walk** | `W A S D` to walk, drag to look, `Shift` to run, `Space` to jump. Double-click a spot to go there. Click to hold the mouse, `Esc` to let go | Stick to walk, drag to look, buttons to run and jump. Double-tap a spot  |
| **Ride** | Follow a tempo through the chowk. Drag to look around, choose Walk to get off                                                               | The same                                                                 |
| **Tour** | Eight stops with a short note on each. Pause, skip, or land at any of them                                                                  | The same                                                                 |

- **Find a place:** press the red plate, or `/`, and type its name in English or Nepali.
- **Map:** press the small map, or `M`, and choose any spot to go there.
- **Time of day:** press the clock for sunrise, noon, sunset, night, any hour or a time-lapse.
- **Hide the controls:** `H`. **All shortcuts:** `?`.

URL options: `?time=HH:MM` holds the sky at an Itahari time, `?place=<landmark id>`
opens at a landmark, `?cam=` reopens a shared view (the Share button writes it).

## How it's built

| Path        | What                                                                    |
| ----------- | ----------------------------------------------------------------------- |
| `client/`   | Vite + React UI + Three.js world (`src/{world,kit,sim,ui,i18n}`)        |
| `pipeline/` | Python (uv) offline pipeline: OSM + Overture + Google 2.5D → city tiles |
| `survey/`   | Measured street-frontage data for the chowk, used by the client         |

City data is **generated, not committed**. The pipeline fetches, merges, measures
and classifies, then exports one compact tile the client streams in:

```bash
cd pipeline
uv sync
uv run python 02_fetch_overture.py
uv run python 03_fetch_heights.py
uv run python 04_merge_buildings.py
uv run python 05_classify.py
uv run python export_phase0.py   # → client/public/tiles/phase0.json
```

Reference imagery is reference only — Street View pixels never ship in the build.
Facades are painted from measurements, not traced from captures.

## Run it locally

Prerequisites: Node 22.12+ (see `.nvmrc`), and [uv](https://docs.astral.sh/uv/) only if
you want to rebuild the city data.

```bash
git clone https://github.com/Aayush0966/Streetahari.git
cd Streetahari
npm install
npm run dev          # http://localhost:5173
```

| Command                               | Does                    |
| ------------------------------------- | ----------------------- |
| `npm run dev`                         | Client with hot reload  |
| `npm run build`                       | Production build        |
| `npm run typecheck` / `lint` / `test` | Checks (also run in CI) |
| `npm run format`                      | Prettier                |

## Coordinates

Everything is metres, local east-north-up, origin inside the Itahari Chowk
roundabout (checked against the highway junction in OSM, within ~10 m). The origin
lives in `pipeline/config.yaml` and `client/src/world/geo.ts`; keep them in sync.

## Contributing

Anyone can contribute. Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) to get started.
One rule that matters here: reference imagery stays reference. Street View
pixels and capture tooling never enter the repo or the build, and private
homes are never labelled.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Building data from Overture Maps and
Google Open Buildings (CC BY 4.0 / ODbL). Weather from Open-Meteo. Interface lettering:
Mukta by Ek Type (SIL Open Font License 1.1).

## License

Code: [MIT](LICENSE) © Aayush Budhathoki. Map and building data keep their own licences above.

<div align="center">

_Built in Itahari, about Itahari._

</div>
