# Itahari, Alive

A living, explorable 3D copy of Itahari in the browser — real streets, real footprints, real heights,
built in a local Terai style, with traffic, people, weather, festivals and AI residents.

The full plan lives in [`docs/ITAHARI-3D-CITY.md`](docs/ITAHARI-3D-CITY.md).

> **Status:** release candidate. The chowk area is built from real footprints and heights, with
> hand-modelled landmarks, a live sun and moon over Itahari, and the Himalaya on the skyline.

URL options: `?time=HH:MM` holds the sky at an Itahari time, `?place=<landmark id>` opens at a
landmark, `?cam=` reopens a shared view (the Share button writes it). `?pose=` is dev-only.
Release builds (`npm run build -w client`) carry a strict Content Security Policy and no source maps.

## Layout

| Path        | What                                                                              |
| ----------- | --------------------------------------------------------------------------------- |
| `client/`   | Vite + React (UI) + Three.js (world). `src/{world,kit,sim,splats,ui,i18n}`        |
| `server/`   | Fastify API, Postgres + PostGIS, SQL migrations in `server/db/migrations/`        |
| `pipeline/` | Python (uv) offline pipeline: OSM + Overture + Google 2.5D → tiles. `config.yaml` |
| `survey/`   | Street-photo tagging scripts (use the pipeline's Python env)                      |
| `assets/`   | Building kit modules, landmark splats, audio                                      |
| `docs/`     | Project plan                                                                      |

## Prerequisites

- Node 22.12+ (see `.nvmrc`)
- [uv](https://docs.astral.sh/uv/) for the Python pipeline (Python 3.13)
- Docker, for local Postgres + PostGIS and Redis

## Getting started

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run db:up
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

The client runs on http://localhost:5173 and proxies `/api` to the server on port 3000
(`GET /api/health` reports API and database status).

### Pipeline

```bash
cd pipeline && uv sync && uv run pytest
```

The city data is generated, not committed. To build the Phase 0 area (±500 m around the
chowk) and see it in the client:

```bash
cd pipeline && uv run python 02_fetch_overture.py && uv run python 03_fetch_heights.py && uv run python 04_merge_buildings.py && uv run python 05_classify.py && uv run python export_phase0.py
```

That writes `client/public/tiles/phase0.json` (~500 KB, ~160 KB gzipped); reload the client.

| Step                    | Status  | Output (git-ignored)                                                    |
| ----------------------- | ------- | ----------------------------------------------------------------------- |
| `01_fetch_osm.py`       | ready   | OSM buildings + roads via Overpass (`data/osm_*.geojson`)               |
| `02_fetch_overture.py`  | works   | Overture buildings, roads, places (POIs) and water (`data/overture_*`)  |
| `04_merge_buildings.py` | Phase 0 | `data/buildings.geojson` with floors and **placeholder** heights        |
| `export_phase0.py`      | Phase 0 | `client/public/tiles/phase0.json` for the client (stand-in for step 07) |
| `preview_map.py`        | works   | `out/preview.svg`, buildings coloured by footprint source               |
| `03`, `05`–`07`         | stubs   | see plan §7                                                             |

Overture buildings include every OSM building (with its OSM way ID), so step 02 alone is
enough to start Phase 0. Step 01 is there for fresher OSM tags once Overpass is reachable.

Heights come from Google Open Buildings 2.5D Temporal (2023), read straight from Google's
public bucket, so no Earth Engine account is needed. Step 04 takes the median height inside
each footprint after correcting a ~3 m offset between the OSM outlines and the raster, and
records where every height came from (`height_source`):

| Source          | Meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `gob25d`        | measured: median 2.5D height in the footprint                               |
| `gob25d_low`    | 2.5D sees under 2 m there: shown as one storey (sheds, very new or ML-only) |
| `mapped_height` | OSM `height` tag                                                            |
| `mapped_floors` | OSM `building:levels` × 3 m, when the 2.5D raster has nothing usable        |
| `placeholder`   | no data at all: seeded 2–4 floors                                           |

The raster's effective resolution is ~4 m, so small buildings and narrow shophouses are
the least reliable. Against the 18 buildings with an OSM floor count, derived floors are
within one floor for all 18 (exact for 9).

### Landmarks

`pipeline/overrides/landmarks.yaml` is the hand-curated list of places people know around
the chowk: which footprints or water body each one is, its English and Nepali name, and
any look overrides (`paint`, `height_m`, `roof: pyramid`). Every entry carries a `status`
and an `evidence` note:

- `from_data`: named in OSM or Overture places; the look is not checked yet.
- `from_photo`: the look is backed by a reference photo (`docs/reference-board.md`).
- `needs_check`: the data looks wrong; a local should confirm before it is changed.

Only public places go in this file; private homes are never labelled (plan §21). After
editing it, re-run `05_classify.py` and `export_phase0.py`.

### What the client draws

- **Buildings:** measured heights; procedural facades by archetype from `05_classify.py`
  (`house` windows and balcony grilles, `shop` rolling shutters under signboards on the
  highways, `modern` glazing for tall buildings near them, `shed`, `plain`); rooftop stair
  towers, black water tanks, solar heaters and rebar stubs (`client/src/kit/`).
- **Itahari Chowk:** one paved junction (not separate road strips) around a model of the
  monument, built from street-level reference images (`client/src/kit/chowkMonument.ts`).
- **Budget check** (Phase 0 area, desktop, shadows on): ~73 draw calls, ~350k triangles.

### Facade textures

Named buildings can carry their own facade from one atlas
(`client/public/textures/facades.webp`, 2048², ~84 KB) and its map (`facades.json`), built by:

```bash
cd pipeline && uv run --group facades python facades/build_atlas.py
```

`pipeline/facades/facades.yaml` lists, per landmark id, how its front, left and other walls
are made of tiles: one-off facades that stretch to fit, or tiles that repeat with the
procedural windows drawn on top (`overlay`). The shader picks the wall group from each
wall's normal, so there is no extra geometry or draw call. Buildings without a set stay
procedural, and the site works without the atlas.

Tiles come from `facades/paint.py` (drawn in metres from measured reference images) or from
your own photos via `photo:` + four corners (`facades/photo.py` straightens them). Street
View and other copyrighted captures are reference only: never put their pixels in the atlas.

### Client controls

- **Fly over** (default): drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom.
- **Places** / landmark name tags: click one to fly there (in walk mode, you're placed 25 m
  south of it, facing it).
- **Walk** (desktop): click the view to look around, W A S D / arrow keys to walk, Shift to
  run, Esc to free the mouse. No collisions yet. The touch joystick is still to do.

## Scripts

| Command                               | Does                                   |
| ------------------------------------- | -------------------------------------- |
| `npm run dev`                         | Client + server with hot reload        |
| `npm run build`                       | Production build of both workspaces    |
| `npm run typecheck` / `lint` / `test` | Checks (also run in CI)                |
| `npm run format`                      | Prettier                               |
| `npm run db:up` / `db:down`           | Start / stop Postgres + Redis (Docker) |
| `npm run db:migrate`                  | Apply pending SQL migrations           |

## Coordinates

Everything is in metres, local east-north-up, origin at Itahari Chowk. The origin is set in
`pipeline/config.yaml`, `client/src/world/geo.ts` and `.env.example` — keep them in sync.
It sits inside the chowk roundabout (checked against the highway junction in OSM, within ~10 m).

## Attribution

Map data © OpenStreetMap contributors (ODbL). Building data from Overture Maps and Google Open
Buildings (CC BY 4.0 / ODbL). Weather from Open-Meteo.
