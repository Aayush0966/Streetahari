# Itahari, Alive

A living, explorable 3D copy of Itahari in the browser — real streets, real footprints, real heights,
built in a local Terai style, with traffic, people, weather, festivals and AI residents.

The full plan lives in [`docs/ITAHARI-3D-CITY.md`](docs/ITAHARI-3D-CITY.md).

> **Status:** project setup only. The client shows a placeholder scene; no city data is built yet.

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

| Step                   | Status | Output (git-ignored, `pipeline/data/`)                             |
| ---------------------- | ------ | ------------------------------------------------------------------ |
| `01_fetch_osm.py`      | ready  | OSM buildings + roads via Overpass (`osm_*.geojson`)               |
| `02_fetch_overture.py` | works  | Overture buildings (OSM + ML footprints) and roads (`overture_*`)  |
| `preview_map.py`       | works  | `pipeline/out/preview.svg`, buildings coloured by footprint source |
| `03_…` to `07_…`       | stubs  | see plan §7                                                        |

Overture buildings include every OSM building (with its OSM way ID), so step 02 alone is
enough to start Phase 0. Step 01 is there for fresher OSM tags once Overpass is reachable.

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
