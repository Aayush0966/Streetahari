<div align="center">

# Streetahari

### Itahari, alive in your browser.

A living, explorable 3D copy of **Itahari, Nepal** — real streets, real building
footprints, real heights — rebuilt in a local Terai style and rendered in real time
with Three.js. No install, no download. Open the link and you're standing at the chowk.

**[▶ streetahari.vercel.app](https://streetahari.vercel.app)**

</div>

---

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
- **Street life** — medians, hoardings, trees, poles with sagging wires, parked
  motorbikes, tempos, buses and people, placed deterministically so the street
  looks the same on every load.

The whole Phase 0 area renders in ~73 draw calls. It flies.

## Controls

| Mode | How |
| --- | --- |
| **Fly over** (default) | Drag to orbit, right-drag / two fingers to pan, scroll or pinch to zoom |
| **Places** | Click a landmark tag to fly straight there |
| **Walk** (desktop) | Click to look, `W A S D` to walk, `Shift` to run, `Esc` to free the mouse |

URL options: `?time=HH:MM` holds the sky at an Itahari time, `?place=<landmark id>`
opens at a landmark, `?cam=` reopens a shared view (the Share button writes it).

## How it's built

| Path | What |
| --- | --- |
| `client/` | Vite + React UI + Three.js world (`src/{world,kit,sim,ui,i18n}`) |
| `server/` | Fastify API, Postgres + PostGIS, SQL migrations |
| `pipeline/` | Python (uv) offline pipeline: OSM + Overture + Google 2.5D → city tiles |
| `survey/` | Street-photo tagging scripts (pipeline Python env) |
| `docs/` | The full plan: [`docs/ITAHARI-3D-CITY.md`](docs/ITAHARI-3D-CITY.md) |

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

Prerequisites: Node 22.12+ (see `.nvmrc`), [uv](https://docs.astral.sh/uv/) for the
pipeline, Docker for Postgres + PostGIS.

```bash
npm install
cp .env.example .env
npm run db:up        # Postgres + PostGIS
npm run db:migrate
npm run dev          # client on :5173, API proxied from :3000
```

| Command | Does |
| --- | --- |
| `npm run dev` | Client + server with hot reload |
| `npm run build` | Production build of both workspaces |
| `npm run typecheck` / `lint` / `test` | Checks (also run in CI) |
| `npm run format` | Prettier |
| `npm run db:up` / `db:down` | Start / stop Postgres (Docker) |
| `npm run db:migrate` | Apply pending SQL migrations |

## Coordinates

Everything is metres, local east-north-up, origin inside the Itahari Chowk
roundabout (checked against the highway junction in OSM, within ~10 m). The origin
lives in `pipeline/config.yaml`, `client/src/world/geo.ts` and `.env.example` —
keep them in sync.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Building data from Overture Maps and
Google Open Buildings (CC BY 4.0 / ODbL). Weather from Open-Meteo.

<div align="center">

*Built in Itahari, about Itahari.*

</div>
