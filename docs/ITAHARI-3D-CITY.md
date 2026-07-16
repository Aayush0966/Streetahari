# Itahari, Alive — Project Plan

A living, explorable 3D copy of Itahari in the browser. Every street and building is in its real place at its real height, built in a local Terai style, with traffic, people, weather, festivals and AI residents.

- **Working title:** Itahari, Alive (other options: Mero Itahari, Itahari.live)
- **Owner:** Aayush Budhathoki
- **Status:** Idea → planning
- **Last updated:** 30 Nov 2026

## Contents

1. [Vision](#1-vision)
2. [Why this is different](#2-why-this-is-different)
3. [Who it's for](#3-who-its-for)
4. [Experience walkthrough](#4-experience-walkthrough)
5. [Feature list](#5-feature-list)
6. [Data sources](#6-data-sources)
7. [Data pipeline](#7-data-pipeline)
8. [The Itahari building kit](#8-the-itahari-building-kit)
9. [Landmarks: photo-real scans](#9-landmarks-photo-real-scans)
10. [The living layer](#10-the-living-layer)
11. [AI residents](#11-ai-residents)
12. [Architecture](#12-architecture)
13. [Data model](#13-data-model)
14. [API and realtime events](#14-api-and-realtime-events)
15. [Rendering and performance](#15-rendering-and-performance)
16. [Design direction](#16-design-direction)
17. [Repository structure](#17-repository-structure)
18. [Roadmap and phases](#18-roadmap-and-phases)
19. [Costs](#19-costs)
20. [Licensing and attribution](#20-licensing-and-attribution)
21. [Privacy, safety and moderation](#21-privacy-safety-and-moderation)
22. [Risks and mitigations](#22-risks-and-mitigations)
23. [Success measures](#23-success-measures)
24. [Open questions](#24-open-questions)
25. [First-week checklist](#25-first-week-checklist)

---

## 1. Vision

Open a link and you're standing at Itahari Chowk. Buses honk on the Mahendra Highway, a tempo pulls out toward Dharan, the tea stall is open and the light matches what it is in Itahari right now. You can walk to your own house, see it the right colour with the right number of floors, and leave a memory there. Then you drag a slider back to 2016 and watch the fields fill up with houses.

It's a digital twin with a soul. It isn't a map and it isn't a game: it's a place you can visit.

### Three goals

1. **Accurate.** Real street layout, real footprints, real heights. Locals should recognise their own lane.
2. **Local.** It should look like the Terai, not like a generic city. Painted concrete, shop shutters, water tanks, unfinished rebar on the roofs.
3. **Alive.** Traffic, people, day and night, weather, festivals and residents who talk back.

## 2. Why this is different

Generic "any city in 3D" tools already exist (OpenWorld3D, Instant Cities, Bmap, Streets GL). They all extrude map footprints into neutral boxes. This project competes on things they can't do:

| Generic 3D city tools   | Itahari, Alive                                                 |
| ----------------------- | -------------------------------------------------------------- |
| Grey or neutral boxes   | Terai building kit with real colours, shops and rooftop detail |
| Same look everywhere    | Built from street photos of Itahari itself                     |
| Landmarks are boxes     | Photo-real scans (Gaussian splats) of the places people know   |
| Generic traffic, if any | Buses, tempos, e-rickshaws, motorbikes on the real routes      |
| No history              | A time machine showing the city growing from 2016 to 2023      |
| No community            | Memory pins, claimed houses, residents who remember you        |
| One language            | Nepali and English                                             |

The one-line pitch: **"Not a 3D map of Itahari. Itahari, alive, in your browser."**

## 3. Who it's for

- **People from Itahari living elsewhere** (Kathmandu, abroad). They'll want to find home and show their family.
- **Locals.** "Is my house there? Is it the right colour?" This is the core sharing loop.
- **Visitors and the curious.** Guided tour, photo mode.
- **Planners, students, journalists.** The time machine and growth data.
- **Portfolio audience.** Proof of 3D, data, backend and AI skills in one piece.

## 4. Experience walkthrough

1. **Arrival.** A short intro flies the camera over the Terai at golden hour, down to Itahari Chowk. The time and weather overlay matches real Itahari right now.
2. **Explore.** WASD or a joystick to walk; switch to bike, tempo or drone view. Pedestrians and traffic move around you.
3. **Find home.** Search for a tole, ward or place name. The camera flies there and the building gets an outline.
4. **Claim and remember.** Tap a building: "This is my house" or "Leave a memory here". Pins glow faintly at night.
5. **Meet people.** Walk up to the tea-stall owner and talk in Nepali or English. They remember you next time.
6. **Time travel.** Open the time machine and drag from 2023 back to 2016. Buildings fade out and fields come back.
7. **Share.** Photo mode gives you a postcard with a location link that opens the same view.

## 5. Feature list

Priority: **P0** = MVP, **P1** = launch version, **P2** = later.

### Exploration

| Feature                       | Priority | Notes                                                 |
| ----------------------------- | -------- | ----------------------------------------------------- |
| Walk mode (first person)      | P0       | Desktop keys and mobile joystick                      |
| Orbit or drone camera         | P0       | Default overview                                      |
| Search by place, tole or ward | P0       | OSM names plus a hand-curated list                    |
| Minimap                       | P1       | 2D overlay that follows the player                    |
| Bike mode                     | P1       | Faster, follows the road graph loosely                |
| Tempo or bus ride             | P1       | Sit in and ride a real route; a scripted path is fine |
| Guided tour                   | P1       | Narrated route through the landmarks                  |
| Fast travel to landmarks      | P1       |                                                       |
| Enter selected buildings      | P2       | Only landmarks or volunteered interiors               |

### City life

| Feature                                  | Priority | Notes                                                       |
| ---------------------------------------- | -------- | ----------------------------------------------------------- |
| Real-time day and night (Asia/Kathmandu) | P0       | Sun position from the date and time                         |
| Live weather (rain, fog, clouds)         | P1       | Open-Meteo, no API key needed                               |
| Traffic on the road graph                | P1       | Motorbikes, buses, tempos, e-rickshaws, cycles              |
| Pedestrians with routines                | P1       | Busier mornings and evenings                                |
| Ambient sound by zone                    | P1       | Highway, market, residential, fields                        |
| Street lights and lit windows at night   | P1       |                                                             |
| Festival modes                           | P2       | Tihar lights, Dashain kites and swings, Chhath by the ponds |
| Stray dogs, cows and goats               | P2       | Small detail, big recognition                               |

### Community

| Feature                        | Priority | Notes                                                             |
| ------------------------------ | -------- | ----------------------------------------------------------------- |
| Memory pins                    | P1       | Text plus an optional photo, moderated                            |
| Claim my house                 | P1       | One claim per account; shown as a subtle flag                     |
| Fix this building              | P1       | Report the wrong colour, floor count or shop; feeds the overrides |
| Live visitors as small avatars | P2       | Like multiplayer cursors                                          |
| Postcard photo mode            | P1       |                                                                   |

### Time and data

| Feature                        | Priority | Notes                                             |
| ------------------------------ | -------- | ------------------------------------------------- |
| Time machine 2016 → 2023       | P1       | From the Google Open Buildings 2.5D temporal data |
| Growth stats panel             | P2       | Buildings per ward per year                       |
| Then and now photo comparisons | P2       | User-submitted                                    |

### AI

| Feature                            | Priority | Notes                        |
| ---------------------------------- | -------- | ---------------------------- |
| Talk to residents                  | P1       | 5–10 characters at first     |
| Residents remember visitors        | P1       | Per-visitor memory           |
| AI tour guide narration            | P2       |                              |
| Residents gossip about city events | P2       | A daily "what happened" feed |

### Accessibility and reach

| Feature                            | Priority | Notes                    |
| ---------------------------------- | -------- | ------------------------ |
| Nepali and English UI              | P0       |                          |
| Low-power mode                     | P0       | For older Android phones |
| Keyboard-only navigation for menus | P1       |                          |
| Reduced motion                     | P1       |                          |

## 6. Data sources

| Layer                                 | Source                                                                        | What we use                                                                         | Notes                                           |
| ------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------- |
| Roads, paths, rivers, land use, names | OpenStreetMap (Overpass API or a Geofabrik Nepal extract)                     | Road graph, road widths, water, parks, fields, POIs                                 | Attribution required                            |
| Building footprints                   | Overture Maps, Buildings theme                                                | Footprints that combine OSM, Microsoft ML Buildings, Google Open Buildings and Esri | Fills gaps where OSM is thin                    |
| Building heights                      | Google Open Buildings 2.5D Temporal                                           | Height raster (0–100 m) per year, 2016–2023                                         | Sample per footprint; ~4 m effective resolution |
| Growth over time                      | Google Open Buildings 2.5D Temporal                                           | Building presence per year                                                          | Powers the time machine                         |
| Terrain                               | Flat Terai, so use a plane with gentle noise; optional SRTM or Copernicus DEM | Ground height                                                                       | Low priority                                    |
| Street-level look                     | Our own phone photos and video; Mapillary where coverage exists               | Facade colour, floors, shop type                                                    | Main source of the local look                   |
| Landmarks                             | Our own phone video, turned into Gaussian splats                              | Photo-real models                                                                   |                                                 |
| Weather                               | Open-Meteo                                                                    | Cloud cover, rain, visibility, temperature                                          | Free, no key                                    |
| Sun and moon                          | Computed (SunCalc or similar)                                                 | Light direction and sky colour                                                      |                                                 |

Where data is missing: map the missing buildings in OpenStreetMap ourselves. It improves the project and gives back to the community at the same time.

## 7. Data pipeline

An offline build step turns raw data into small tiles the browser streams in.

```
 OSM extract ─┐
 Overture ────┼─► 1. Clip to Itahari boundary
 Google 2.5D ─┘   2. Project lat/lon → local metres (origin = Itahari Chowk)
                  3. Merge & dedupe footprints (prefer OSM > Overture)
                  4. Attach height (median of 2.5D pixels inside footprint)
                  5. Estimate floors = round(height / 3.0), clamp 1–12
                  6. Classify archetype (see §8) from tags + size + location
                  7. Apply overrides (street-photo survey + user fixes)
                  8. Build road graph (nodes, edges, lanes, speed)
                  9. Cut into 250 m × 250 m tiles
                 10. Write per tile: buildings.bin, roads.bin, props.json
                 11. Generate low-detail far tiles (merged, simplified)
                                   │
                                   ▼
                       /tiles/{z}/{x}/{y}/…  → CDN
```

### Tools

- Python with GeoPandas, Shapely and Rasterio for the geometry and raster work.
- DuckDB to query Overture's GeoParquet files straight from cloud storage, clipped to Itahari.
- Google Earth Engine to export the 2.5D height and presence rasters for the Itahari area.
- A Node script to pack tiles into compact binary (typed arrays) for fast loading.

**Coordinate system:** everything in metres, local east-north-up, origin at Itahari Chowk. Keep a `geo.json` holding the origin lat/lon so features can be converted back for search and links.

**Rebuilds:** the pipeline is rerunnable. A weekly job pulls OSM changes and user-approved fixes and regenerates only the tiles that changed.

## 8. The Itahari building kit

This is what makes the project look like Itahari instead of anywhere. Each building is generated procedurally from a small set of inputs.

### Inputs per building

```json
{
  "id": "b_10293",
  "footprint": [[x, z], ...],
  "height_m": 11.2,
  "floors": 4,
  "archetype": "terai_rcc_shophouse",
  "seed": 82731,
  "paint": "#E8B23A",
  "trim": "#FFFFFF",
  "ground": "shutters",
  "roof": ["water_tank", "rebar_stubs", "solar_heater"],
  "sign": { "text_ne": "…", "text_en": "…", "color": "#C81E1E" },
  "source": "overture+survey",
  "year_built_est": 2019
}
```

### Archetypes

| Archetype                        | Where                                 | Key traits                                                     |
| -------------------------------- | ------------------------------------- | -------------------------------------------------------------- |
| `terai_rcc_house`                | Residential lanes                     | 2–4 floors, painted concrete, steel-grill balconies, flat roof |
| `terai_rcc_shophouse`            | Highways, market streets              | Ground-floor shutters, signboards, living floors above         |
| `shop_row`                       | Along the Mahendra and Koshi highways | Continuous facades, dense signs, awnings                       |
| `tin_roof_house`                 | Edges of town                         | 1 floor, corrugated roof, small yard                           |
| `mud_thatch_house`               | Rural wards                           | Low walls, thatch or tile roof, courtyard                      |
| `commercial_modern`              | Main roads                            | Glass and cladding panels, 4–8 floors                          |
| `school` / `office` / `hospital` | Tagged POIs                           | Long blocks, compound walls, gates                             |
| `temple` / `mosque` / `church`   | Tagged POIs                           | Use a scan where available, otherwise a simple shrine kit      |

### Local details (these do the recognition work)

- Steel rebar stubs on the top floor ("next floor someday")
- Black plastic water tanks and solar water heaters on roofs
- Rolling shutters with painted shop names
- Hoarding and flex signboards in Devanagari and English
- Steel-grill balconies, laundry lines, potted plants
- Compound walls with gates for houses set back from the road
- Satellite dishes, tangled power lines on concrete poles
- Paint palette: turmeric yellow, pink, sky blue, mint green, cream and white trim

### Generation rules

1. Extrude the footprint to `height_m`.
2. Split each facade into floor bands (3 m) and bays (2.5–3.5 m).
3. Fill bays from the archetype's module set (window, door, shutter, balcony) using `seed` for variety.
4. Add roof props by archetype and a random draw.
5. Bake everything into a few shared textures (a texture atlas) so thousands of buildings render with very few draw calls.

### Making facades match reality

- **Survey ride:** record video along the main roads with a phone mount.
- **AI tagging:** a vision model reads frames and outputs paint, floors, ground type and sign text for each building it can see.
- **Matching:** GPS position plus camera heading identifies which footprint each detection belongs to.
- **Overrides:** store the results in `building_overrides`. Survey results beat estimates, and approved user fixes beat both.
- Unsurveyed buildings keep a plausible random look from their archetype.

## 9. Landmarks: photo-real scans

Pick 5–10 places everyone in Itahari knows, such as the chowk itself, a major temple, a well-known market, a school or a park. These are the "wow" moments.

- **Capture:** walk slowly around the place with a phone for 1–3 minutes, in steady light (overcast is best), keeping the subject in frame.
- **Process:** turn the video into a 3D Gaussian splat (Postshot, Polycam, Luma, or open-source gsplat/nerfstudio), clean it up in SuperSplat, and export a compressed splat file.
- **Render:** use Spark (World Labs' Gaussian splat renderer for Three.js). It supports level-of-detail streaming and mixes with normal Three.js meshes.
- **Blend in:** place each splat at its real coordinates. The procedural city fades to the splat within about 30 m, and the procedural mesh stays as the fallback for far views and low-power mode.
- **Target:** one landmark per weekend once the core is done.

## 10. The living layer

### Time of day

- Real Asia/Kathmandu time by default, with an override slider.
- Sun position drives light direction, colour and shadows.
- At night, street lights and a random share of windows come on, and shop shutters close around 9–10 pm.

### Weather

- Poll Open-Meteo every 15 minutes and cache it on the server.
- **Rain** gets particles, wet ground, darker sky and rain sound. **Fog** (common in winter mornings in the Terai) gets distance fog with a lower visibility limit. **Clouds** drive the sky shader's cloud coverage.

### Traffic

- A road graph from OSM, with lanes simplified to one lane each way except on the highways.
- Vehicle mix by road type: highways get buses, trucks and motorbikes; town roads get motorbikes, e-rickshaws and tempos; lanes get cycles and the odd motorbike.
- Simple agent rules: follow the lane, keep a gap, slow at junctions, pick a random turn weighted by road size, and honk occasionally.
- Density follows the clock: a morning rush, a quiet afternoon, an evening peak, a near-empty night.
- The simulation runs client-side and only near the player (a 400 m radius). Vehicles spawn and despawn at the edges.

### Pedestrians

- Walk along road edges and paths.
- Clusters form at shops, bus stops and the chowk.
- Routines by time: school uniforms in the morning, market crowds in the evening.

### Sound

Layered ambience by zone, crossfaded as you move:

| Zone        | Sound                                               |
| ----------- | --------------------------------------------------- |
| Highway     | Engines, horns, bus conductors calling destinations |
| Market      | Chatter, shutters, music from shops                 |
| Residential | Birds, distant TV, pressure cookers, dogs           |
| Fields      | Wind, insects, frogs at night                       |

### Festivals

A calendar file maps dates to scene changes: lights and diyos for Tihar, kites and bamboo swings for Dashain, gatherings at the ponds for Chhath, and colour in the air for Holi. Dates come from a hand-maintained yearly calendar.

## 11. AI residents

### The first cast (examples)

| Name (placeholder) | Role                | Where            | Personality                                |
| ------------------ | ------------------- | ---------------- | ------------------------------------------ |
| Kanchha Dai        | Tea stall owner     | Near the chowk   | Knows everyone, loves gossip               |
| Didi               | Vegetable seller    | Market           | Bargains hard, warm underneath             |
| Driver             | Tempo driver        | Tempo stand      | Complains about traffic and fuel prices    |
| Student            | Plus-two student    | Near a school    | Wants to go abroad, unsure                 |
| Hajur Ba           | Retired grandfather | Residential lane | Remembers Itahari "when it was all fields" |

The grandfather pairs naturally with the time machine: he can tell stories about how the city grew.

### How they work

- **Profile:** a fixed character sheet (personality, speech style, what they know, what they never discuss).
- **Schedule:** where they are by hour; the shop closes at night.
- **Memory:** a per-visitor memory of short summaries ("Aayush from Kathmandu, asked about momo"), plus a shared memory of city events.
- **Grounding:** a small fact file about real places, so residents talk about Itahari accurately and don't invent facts.
- **Language:** replies in the visitor's language, Nepali or English, with natural code-mixing.
- **Model:** a cloud LLM API for launch, or a local Ollama model for development. Keep replies short.

### Guardrails

- They stay in character and never claim to be real people.
- No real private individuals: residents are fictional composites.
- Rate limits per visitor, and a daily token budget per character.
- Cache common greetings and replies.

## 12. Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  UI (React)  ── search, menus, pins, chat, time machine         │
│       │                                                          │
│  World (Three.js)                                                │
│   ├─ Tile streamer ── loads tiles near camera, LOD far tiles     │
│   ├─ Building builder (Web Worker) ── kit → instanced meshes     │
│   ├─ Splat layer (Spark) ── landmarks                            │
│   ├─ Sky, sun, weather, post-processing                          │
│   ├─ Traffic & pedestrian sim (Web Worker)                       │
│   └─ Audio engine (Web Audio, zone crossfades)                   │
└──────────────┬───────────────────────────────┬──────────────────┘
               │ HTTPS (static tiles, splats)  │ WebSocket + REST
               ▼                               ▼
      ┌─────────────────┐            ┌──────────────────────┐
      │ CDN / object    │            │ Node API (Fastify)   │
      │ storage (tiles, │            │  ├─ pins, claims     │
      │ splats, audio)  │            │  ├─ fixes queue      │
      └─────────────────┘            │  ├─ residents (LLM)  │
                                     │  ├─ weather cache    │
                                     │  └─ presence (WS)    │
                                     └─────────┬────────────┘
                                               ▼
                                     ┌──────────────────────┐
                                     │ Postgres + PostGIS   │
                                     │ (+ Redis for presence│
                                     │  and rate limits)    │
                                     └──────────────────────┘

Offline: Python + DuckDB pipeline ──► tiles ──► CDN
```

### Stack summary

- **Frontend:** Vite, React for the UI, Three.js for the world, Spark for splats, Web Workers, Web Audio.
- **Backend:** Node (Fastify or Express), Socket.IO for presence, Postgres with PostGIS, Redis.
- **Pipeline:** Python, GeoPandas, DuckDB, Earth Engine export.
- **Hosting:** static files on a CDN (Cloudflare R2 or Pages); the API on a small VPS.

## 13. Data model

The schema lives in [`server/db/migrations/0001_init.sql`](../server/db/migrations/0001_init.sql).

```sql
-- Buildings live in tiles; the DB holds overrides and community data.
CREATE TABLE building_overrides (
  building_id   TEXT PRIMARY KEY,
  paint         TEXT,
  floors        SMALLINT,
  ground        TEXT,          -- shutters | door | wall | gate
  sign_ne       TEXT,
  sign_en       TEXT,
  source        TEXT NOT NULL, -- survey | user_fix | manual
  updated_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE fixes (
  id            BIGSERIAL PRIMARY KEY,
  building_id   TEXT NOT NULL,
  visitor_id    UUID NOT NULL,
  field         TEXT NOT NULL,
  value         TEXT NOT NULL,
  photo_url     TEXT,
  status        TEXT DEFAULT 'pending', -- pending | approved | rejected
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE pins (
  id            BIGSERIAL PRIMARY KEY,
  visitor_id    UUID NOT NULL,
  geom          GEOGRAPHY(POINT) NOT NULL,
  building_id   TEXT,
  text          TEXT NOT NULL CHECK (char_length(text) <= 280),
  photo_url     TEXT,
  lang          TEXT,
  status        TEXT DEFAULT 'pending',
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE claims (
  building_id   TEXT PRIMARY KEY,
  visitor_id    UUID NOT NULL UNIQUE,  -- one claim per visitor
  display_name  TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE residents (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  profile       JSONB,   -- personality, knowledge, schedule
  home_geom     GEOGRAPHY(POINT)
);

CREATE TABLE resident_memories (
  id            BIGSERIAL PRIMARY KEY,
  resident_id   TEXT REFERENCES residents(id),
  visitor_id    UUID,     -- null = shared city memory
  summary       TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE visitors (
  id            UUID PRIMARY KEY,
  display_name  TEXT,
  lang          TEXT DEFAULT 'ne',
  created_at    TIMESTAMPTZ DEFAULT now()
);
```

Visitors are anonymous by default: a random ID stored in the browser, the same pattern as the games site. Accounts are optional and only needed to claim a house.

## 14. API and realtime events

### REST

| Method | Path                          | Purpose                                |
| ------ | ----------------------------- | -------------------------------------- |
| GET    | `/api/search?q=`              | Places, toles, wards, landmarks        |
| GET    | `/api/pins?bbox=`             | Approved pins in view                  |
| POST   | `/api/pins`                   | Create a pin (goes to moderation)      |
| POST   | `/api/claims`                 | Claim a building                       |
| POST   | `/api/fixes`                  | Suggest a building fix                 |
| GET    | `/api/overrides?tile=`        | Overrides for one tile                 |
| GET    | `/api/weather`                | Cached Itahari weather                 |
| POST   | `/api/residents/:id/talk`     | Send a message, get a reply (streamed) |
| GET    | `/api/timeline/:year/tile/:t` | Building presence for the time machine |

### WebSocket (presence)

| Event             | Direction       | Payload                                                |
| ----------------- | --------------- | ------------------------------------------------------ |
| `presence:join`   | client → server | `{ tile, name? }`                                      |
| `presence:move`   | client → server | `{ x, z, heading }`, throttled to 4/s                  |
| `presence:update` | server → client | Nearby visitors in the same and neighbouring tiles     |
| `city:event`      | server → client | Festival start, weather change, resident announcements |

## 15. Rendering and performance

### Budgets

| Target              | Desktop  | Mid-range Android             |
| ------------------- | -------- | ----------------------------- |
| Frame rate          | 60 fps   | 30 fps                        |
| Draw calls          | < 400    | < 150                         |
| Triangles on screen | < 2 M    | < 500 k                       |
| First view ready    | < 4 s    | < 8 s on 4G                   |
| Initial download    | < 6 MB   | < 4 MB                        |
| Per tile            | < 300 KB | same, with low-power textures |

### Techniques

- **Instancing and merged meshes:** buildings in a tile are merged into a few meshes by material; props (tanks, poles, trees) are instanced.
- **Texture atlas:** every facade module shares one or two atlases.
- **Three levels of detail:** near (full kit and props, < 300 m), mid (plain extrusions with a facade colour texture, < 1.2 km), far (one merged low-poly block per tile).
- **Streaming:** load tiles in rings around the camera and unload behind.
- **Workers:** building generation and the traffic sim run off the main thread.
- **Shadows:** one cascaded sun shadow near the camera; baked contact shadows elsewhere.
- **Low-power mode:** no shadows, no splats, lower resolution and fewer agents. Turned on automatically when the frame rate drops.
- **WebGPU:** use it where supported, with a WebGL2 fallback.

## 16. Design direction

- **Mood:** warm, nostalgic and real. Golden hour by default in the intro.
- **The UI stays out of the way:** thin overlays, large readable type, Devanagari and Latin given equal care.
- **Signature moment:** the time machine slider, with buildings rising out of fields as you drag.
- **Colour:** take the UI palette from the city itself (paint colours, signboard red, field green), not from a tech template.
- **Sound is half the experience:** spatial audio from the first prototype.

## 17. Repository structure

```
itahari-alive/
├─ pipeline/                 # Python, offline
│  ├─ 01_fetch_osm.py
│  ├─ 02_fetch_overture.sql  # DuckDB
│  ├─ 03_heights_gee.js      # Earth Engine export script
│  ├─ 04_merge_buildings.py
│  ├─ 05_classify.py
│  ├─ 06_roads_graph.py
│  ├─ 07_tile.py
│  └─ config.yaml            # bbox, origin, tile size
├─ survey/                   # street-photo tagging
│  ├─ extract_frames.py
│  ├─ tag_buildings.py       # vision model → paint/floors/ground/sign
│  └─ match_footprints.py
├─ client/
│  ├─ src/
│  │  ├─ world/              # tiles, buildings, sky, weather, audio
│  │  ├─ kit/                # building modules & generator
│  │  ├─ sim/                # traffic & pedestrians (workers)
│  │  ├─ splats/             # Spark integration
│  │  ├─ ui/                 # React overlays
│  │  └─ i18n/ (ne.json, en.json)
│  └─ public/
├─ server/
│  ├─ routes/ (pins, claims, fixes, residents, weather, search)
│  ├─ residents/ (profiles, prompts, memory)
│  ├─ realtime/ (presence)
│  └─ db/migrations/
├─ assets/
│  ├─ kit/                   # facade modules, atlases
│  ├─ splats/
│  └─ audio/
└─ docs/
   └─ ITAHARI-3D-CITY.md     # this file
```

## 18. Roadmap and phases

### Phase 0: Prove it (week 1)

- Fetch OSM and Overture data for about 1 km² around Itahari Chowk.
- Extrude the buildings to their real heights and render them in Three.js.
- Add a walk camera.
- **Done when:** you can walk from the chowk down one highway and recognise the shape of the streets.

### Phase 1: The Itahari look (weeks 2–4)

- Building kit v1: three archetypes, a texture atlas, roof props.
- Roads with markings, footpaths, trees and poles.
- Day and night lighting.
- One survey ride along the main roads, with the AI tagging applied.
- **Done when:** a local person recognises their street from a screenshot.

### Phase 2: Alive (weeks 5–7)

- Traffic and pedestrian sims, time-of-day density.
- Live weather and the ambient sound zones.
- The tiles cover the whole urban core.
- **Done when:** a 30-second clip of the chowk feels like being there.

### Phase 3: Community (weeks 8–9)

- Search, memory pins, claim my house, building fixes, moderation tools.
- Postcard mode and share links.
- **Done when:** 20 test users from Itahari have found and claimed their houses.

### Phase 4: Time and landmarks (weeks 10–11)

- The time machine (2016–2023).
- The first 3–5 landmark scans.
- **Done when:** the time machine clip is ready to share.

### Phase 5: Residents (weeks 12–13)

- 5 AI residents with schedules and memory, Nepali and English.
- **Done when:** a conversation with the grandfather about old Itahari feels genuine.

### Phase 6: Launch

- Performance pass on cheap Android phones.
- Launch video (fly in, rising buildings, a conversation, a share card).
- Post to Itahari and Nepali community groups, Reddit r/Nepal, Hacker News (Show HN) and the Three.js forum.

**Total:** about 3 months part-time to launch. Landmarks and residents keep growing after that.

## 19. Costs

| Item                          | Estimate       | Notes                                                     |
| ----------------------------- | -------------- | --------------------------------------------------------- |
| Map and building data         | Free           | Attribution required                                      |
| Weather API                   | Free           | Open-Meteo                                                |
| CDN and storage               | $0–5/month     | Cloudflare R2 or Pages free tiers likely enough at first  |
| API server (VPS)              | $5–10/month    | Node, Postgres, Redis on one box                          |
| LLM for residents             | $5–30/month    | Depends on traffic; caching and short replies keep it low |
| Vision tagging for the survey | One-off, small | Or run a local vision model                               |
| Splat processing              | Free–low       | Open-source tools, or a paid app's free tier              |

## 20. Licensing and attribution

- **OpenStreetMap:** © OpenStreetMap contributors, ODbL. Show attribution in the UI. Data that is a derived database must be shared under the same licence.
- **Overture Maps buildings:** check the licence of each source layer (much of it is ODbL); attribute Overture and its sources.
- **Google Open Buildings 2.5D:** CC BY 4.0 and ODbL. Attribute Google Research and Copernicus Sentinel-2.
- **Open-Meteo:** attribute as their terms ask.
- **Your own scans and photos:** yours. Put a clear credits page in the app.
- **User content:** users grant a licence to show their pins and photos; they can delete them at any time.

## 21. Privacy, safety and moderation

- No interiors of private homes unless the owner volunteers them.
- No faces or number plates in street imagery. Blur any photos used in the app, or use them only for tagging and never show them.
- Claims are public but light: only a display name and a small flag. Never an address label or contact details.
- Pins: moderated before they appear, with a report button and a filter for personal information (phone numbers, full names of private people).
- AI residents: fictional; no impersonation of real people; content filters on both input and output.
- Data minimisation: anonymous visitor IDs by default; no location tracking of real users.

## 22. Risks and mitigations

| Risk                                  | Impact             | Mitigation                                                                          |
| ------------------------------------- | ------------------ | ----------------------------------------------------------------------------------- |
| Missing or wrong building data        | City looks patchy  | Overture fill-in, survey overrides, the user fix flow, mapping in OSM ourselves     |
| Height data is noisy (4 m resolution) | Wrong floor counts | Clamp to plausible values, the survey overrides it, users fix it                    |
| Too slow on cheap phones              | People leave       | Strict budgets, LOD, low-power mode, test on a real budget Android phone every week |
| Scope creep                           | Never ships        | Phase gates; ship Phase 2 as a public preview                                       |
| LLM costs spike                       | Bills              | Per-visitor limits, caching, short replies, a local model fallback                  |
| Spam or abuse in pins                 | Bad content        | Moderation queue, rate limits, filters                                              |
| Privacy concerns from residents       | Trust              | Section 21 rules, an easy removal request form                                      |
| It feels like the generic tools       | Loses the point    | Invest early in the building kit and sound                                          |

## 23. Success measures

- **Recognition:** 8 out of 10 local testers find and recognise their own street without help.
- **Sharing:** at least 30% of visitors open photo mode or share a link.
- **Community:** 500 memory pins and 300 claimed houses in the first month.
- **Performance:** 30 fps on a mid-range Android phone in the city core.
- **Portfolio:** a 60-second launch video that makes people ask "how did you build this?"

## 24. Open questions

1. Exact boundary: only the urban core first, or all of the sub-metropolitan city (about 94 km²)?
2. Which 5–10 landmarks matter most to people from Itahari?
3. Final name: Itahari, Alive, Mero Itahari, or something else?
4. Accounts for claims: Google sign-in, phone number, or anonymous with a recovery code?
5. Nepali-first or English-first default?
6. Should the source be open? An open-source pipeline would let other Nepali cities copy the approach.

## 25. First-week checklist

- [ ] Decide the Phase 0 area (about 1 km² around Itahari Chowk) and write its bounding box into `config.yaml`.
- [ ] Download the OSM data for that area (Overpass) and check how many buildings are mapped.
- [ ] Query the Overture buildings for the same area with DuckDB; compare the counts with OSM.
- [ ] Export the Google 2.5D heights (2023) for the area from Earth Engine.
- [ ] Merge and extrude the buildings; render them in a bare Three.js scene with a walk camera.
- [ ] Take 20 photos along one main road for the building kit's reference board.
- [ ] Map any obviously missing buildings in OSM.
- [ ] Record a 15-second clip of the extruded city and compare it side by side with real photos.

---

Built with open data. Map data © OpenStreetMap contributors. Building data from Overture Maps and Google Open Buildings.
