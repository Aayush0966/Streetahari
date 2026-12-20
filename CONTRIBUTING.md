# Contributing to Streetahari

Thanks for helping build Itahari in the browser.

## Setup

```bash
git clone https://github.com/Aayush0966/Streetahari.git
cd Streetahari
npm install
npm run dev          # http://localhost:5173
```

Node 22.12+ (see `.nvmrc`). The Python pipeline in `pipeline/` needs
[uv](https://docs.astral.sh/uv/) and is only required to rebuild city data;
the committed `client/public/tiles/phase0.json` is enough to run the client.

## Before you open a pull request

Run the same checks CI runs:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

If you touched `pipeline/`:

```bash
cd pipeline
uv sync --group facades
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

## Ground rules

- **Realism over cartoon.** Facades, colours and street furniture should look
  like Itahari actually looks. When in doubt, measure — don't invent.
- **Reference imagery stays reference.** Street View pixels, capture runs and
  photo references are never committed or shipped. Facades are painted from
  measurements, not traced from captures.
- **Public places only.** Landmarks get names; private homes never do.
- **Data keeps its licence.** OpenStreetMap (ODbL), Overture Maps and Google
  Open Buildings data keep their own licences — keep attribution intact.
- **Generated data is not committed**, except the shipped
  `client/public/tiles/phase0.json` tile.
- Keep the coordinate origin in `pipeline/config.yaml` and
  `client/src/world/geo.ts` in sync if you ever touch it.

## Reporting a problem

Open an issue with what you saw, where (a `?place=` or `?cam=` link helps),
and your browser/device. Screenshots of the 3D view are welcome; please don't
attach Street View captures.
