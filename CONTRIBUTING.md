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
the committed city data in `client/public/` is enough to run the client.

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
- **Generated data is not committed**, except what the page ships:
  `client/public/tiles/phase0.json`, `client/public/tiles/extras.json` and
  `client/public/textures/land.webp`.
- Keep the coordinate origin in `pipeline/config.yaml` and
  `client/src/world/geo.ts` in sync if you ever touch it.

## If you know a building

The colours, walls and roofs of ordinary houses are typical of Itahari, not
surveyed. You can put them right without writing code:

1. Open the city, pick the building and press **Correct building**.
2. Choose its colour, walls, floors, use and roof. Do a whole street if you like.
3. Press **Download my corrections** and open an issue or pull request with the
   file.

Accepted corrections go into `client/public/fixes/buildings.json`, where everybody
sees them. The file holds building ids and looks only. Say how you know (you live
there, you walked past), and never who lives in a building.

## Stories and photos

Stories live in `client/public/stories/stories.json`, in English and Nepali, each at a
public place (`lm` is a landmark id) and each with a source people can open. Where
sources disagree, say so.

A story can carry photos you took yourself, or have written permission to use. Put a
WebP of at most 1600 px next to the file and add it to the story:

```json
"photos": [
  {
    "src": "/stories/chowk-1998.webp",
    "caption": { "en": "The chowk in 1998", "ne": "सन् १९९८ को चोक" },
    "credit": "Name of the photographer"
  }
]
```

No Street View captures, no recognisable strangers up close, no private homes.
Photos visitors pin for themselves in the app never leave their device.

## Reporting a problem

Open an issue with what you saw, where (a `?place=` or `?cam=` link helps),
and your browser/device. Screenshots of the 3D view are welcome; please don't
attach Street View captures.
