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

> [!NOTE]
> **The city is complete:** everything planned for it is built. If a house or a shop
> looks different from the real one, you can correct it in the city itself, and fixes are
> welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

## What you're looking at

Itahari Chowk is where the Mahendra Highway meets the Koshi Highway, and it's the
heart of this build: one paved junction wrapped around a hand-modelled monument,
ringed by the shop rows, hoardings, median fences, zebra crossings and signboards
you'd actually see standing there.

From there the city reaches about a kilometre in every direction: some 10,000 buildings,
1,000 streets and lanes, the canals and the Tengra khola, schools, the hospital, the stadium
and the paddy at the edge of town. Only what is near you is built in detail, a few
milliseconds at a time, so it stays smooth in a browser.

Everything around the chowk is data, not decoration:

- **Real footprints** — buildings and roads from OpenStreetMap and Overture Maps,
  merged and deduplicated in an offline Python pipeline.
- **Real heights** — measured per building from Google Open Buildings 2.5D, with
  every height tagged by where it came from. No guessing dressed up as fact.
- **Houses with depth** — every ordinary building is planned from its footprint, height
  and neighbours: windows and doors set into brick, plaster, paint or tile, balconies
  and sunshades, shops below with homes above, old tin roofs, unfinished floors with
  rebar, washing, water tanks and dishes. The rest of each house is typical of the town,
  not surveyed.
- **True colours** — about 160 houses, mostly north and west of the chowk, have
  the wall and roof colours they had in August 2023. A script read them from an openly
  licensed drone photo, so a few may be a neighbour's. Big blue and red roofs elsewhere come
  from satellite pictures. The other houses follow the mix the photo shows, and anyone who
  knows a building can correct it.
- **Named landmarks** — the places people know, hand-curated with English and
  Nepali names, each backed by an evidence note. Public places only; private
  homes are never labelled.
- **Real places** — about 200 shops, schools, clinics, banks, hotels and temples carry their
  own names, where Overture Maps has them. Which wall a board hangs on is our choice, and
  some shops will have moved. Tell us and it can be corrected.
- **Street life** — motorbikes and electric rickshaws ride the lanes by the visitor, cows rest
  on the verge, dogs wait at the tea stalls. These are typical of the town, not surveyed.
- **Facade atlas** — hero buildings carry their own painted facades from a single
  texture atlas, picked per wall in the shader. Zero extra draw calls.
- **Real trees and fields** — trees stand where a 1 m canopy height map sees them, at the
  height it measured. Beyond the town, the land is a Sentinel-2 picture with the roads
  and tree lines of the surrounding plain.
- **The way north** — Charkose Jhadi, the jungle between Itahari and Dharan, then Dharan
  with its houses, the Koshi Highway winding up to Bhedetar, and the snow peaks behind, all
  from elevation, forest and map data. Heights are drawn taller than life, as the eye
  remembers them. The tower at Bhedetar and Dharan's clock tower are sketched, not measured.
  All of this is a view to fly over: walking and riding end at the edge of Itahari.
- **Budhi Khola** — the river east of town with its sand banks and the highway bridge. This
  is where Chhath is kept. Its course and width come from the map; the bathing steps and
  the shape of the bridge are not measured.
- **Mechi Kali Pokhari** — the pond has its true outline and pavilion. The lotus, lamps and
  garden round it are an idea of how it could look, not a record.
- **Round the town** — paddies, beds, hedges and garden trees between the last houses and
  the fields. The land's colours come from the satellite; these small plots and trees are
  typical, not surveyed.
- **Live sky** — a real sun and moon over Itahari, daylight that follows the
  actual time, night lights after dark, and the Himalaya on the skyline. Monsoon rain
  leaves mirrors on the road; winter fog closes in on the lanes.
- **A day's rhythm** — vegetable sellers at first light, shutters going up, school
  children, evening crowds, quiet nights. The hours are typical, not counted.
- **Street life** — medians, hoardings, trees, poles with sagging wires and parked
  motorbikes, placed deterministically so the street looks the same on every load.
- **Moving traffic** — motorbikes, tempos, cars, microbuses and buses keep to the left,
  queue at the signals, circle the chowk clockwise and brake for you. No vehicle near you
  comes or goes in plain view. Whoever turns left uses the separate left lane, on every arm
  of the chowk. People walk the pavements and cross on the green man. Where they go is
  simulated, not recorded.
- **Its people** — twelve modelled bodies with faces and hair, in sari, kurta suruwal, daura and
  dhaka topi, school uniform, shirts and jeans, dyed differently each time. They walk, stand,
  talk, carry umbrellas in the rain, sell vegetables and ride along. None is a real person.

On Medium the town and the country round it take 500–900 draw calls and about 2 million
triangles, depending on the view. Almost all of the time goes into pixels, so that is where it is
saved: solid things are drawn from near to far and the ground and sky last (`world/drawOrder.ts`),
noise comes from a small picture instead of arithmetic (`world/noise.ts`), and grit, plaster and
brick are only read where a pixel is small enough to show them (`world/surfaces.ts`). Screens faster
than 90 Hz get every second or third picture, evenly (`world/pace.ts`).

The city opens at Medium. Where that runs below 38 pictures a second it goes down to Low and says
so. What the visitor chooses in Settings stays. High draws finer than the screen and shows small
details from further away. Phones skip the effects. Settings also names what draws the city: many
laptops have a strong graphics card but give the browser the weak one.

The loading screen looks north across Itahari Chowk at dusk. Its picture comes from the city
itself (`client/public/loading/city.webp`). The page shows it while the app starts, then reports
progress as the streets, people and lighting come together. The picture fades after the first
frame is drawn. Distant blocks still load as you move.

A release keeps its files on the visitor's disk (`client/sw.template.js`), so the second visit
downloads nothing and also opens without a connection. Every file carries a hash of its contents,
so after an update only what changed is fetched. Shaders are made while the city is being built,
not when the visitor meets the first thing that needs them.

On Medium and up, daylight and shop light bounce between the houses. The graphics card traces the
rays itself, a little each frame while the sun moves (`world/bounce.ts`). Asphalt, soil, brick,
plaster and concrete are modelled in Blender, stone by stone and crack by crack, and baked into two
small pictures (`pipeline/blender/tiles.py`, `world/surfaces.ts`); no photographs are used. A map of
the road edges (`world/roadMap.ts`) tells the ground where tyres run and where the tarmac crumbles.

The chairs, gas cylinders, sacks, crates, bricks, weeds and litter along the streets, and the leaves
of the trees, are Blender models too (`props.py`, `foliage.py`). They stand where there is room
between traffic and walls (`world/clutter.ts`), but not at the exact spots they have in real life.

People come in three versions, from about 5,000 triangles close by to about 500 across the street,
and the graphics card bends them. Their steps are worked out from the length of their legs, so feet
don't slide (`kit/gait.ts`). Cars, buses, trucks, tempos and motorbikes are shaped from a few
curves and painted in the browser (`kit/coachwork.ts`, `kit/vehicles.ts`).

## Getting around

Three controls are always there: the red plate to find a place, Settings, and Fly, Walk and Bike.
Settings holds the rest. Keys `1` to `7` choose any of the seven ways to see the city:

| Mode      | Mouse and keyboard                                                                                                                                                               | Touch                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Fly**   | Drag to turn, right-drag or `W A S D` to move, scroll or `R` / `F` to zoom, `Q` / `E` to turn. Double-click a street to land there                                               | One finger turns, two fingers move and zoom. Double-tap a street to land            |
| **Walk**  | `W A S D` to walk, drag to look, `Shift` to run, `Space` to jump. Double-click a spot to go there. Click to hold the mouse, `Esc` to let go                                      | Stick to walk, drag to look, buttons to run and jump. Double-tap a spot             |
| **Bike**  | Ride a motorbike yourself. `W` to go, `S` to brake and walk back, `A` / `D` to steer, `Space` to brake hard, `B` for the horn, `C` for the rider's own view. Drag to look around | Stick up to go, down to brake, sideways to steer; buttons for the horn and the view |
| **Tempo** | Follow a tempo through the chowk. Drag to look around, choose Walk to get off                                                                                                    | The same                                                                            |
| **Tour**  | Eight stops with a short note on each. Pause, skip, or land at any of them                                                                                                       | The same                                                                            |

| **Film** | A day in Itahari and the country round it in six shots, drawn in 4K where the computer can. Arrow keys skip, `Esc` leaves | The same |
| **Years** | Every mapped building from 2016 to 2023: orange where one appeared, blue where one grew by a floor | The same |

On the motorbike, keep left and stop at red: the traffic treats you as one of its own, and a
short note says when you are on the wrong side or have jumped a light. The separate lane on the
far left turns left without waiting. The bike changes gear by itself, leans into bends, climbs
kerbs and is stopped by walls and other vehicles. Its engine sound is worked out in the browser,
pulse by pulse (`world/bikeSound.ts`); no recordings are used.

- **Find a place:** press the red plate, or `/`, and type its name in English or Nepali.
- **Map:** press the red plate and then the map beside the search box, or `M`. Choose any spot to
  go there.
- **Sky:** open the menu and drag the sun to any hour. Below it are monsoon, winter fog, Tihar,
  Holi and Chhath, which takes you to the river.
- **Back to the chowk:** press Fly again while flying.
- **Names:** hidden until you ask for them in the menu or with `L`. Then every known place wears its
  name, and stories and photos their pins.
- **Stories and photos:** choose one in the search, or press its marigold pin, to read a short
  story with its source. Pick
  any spot to pin a photo of your own there; it stays on your device.
- **Put a building right:** pick a building you know and choose its real colour, walls,
  floors and roof. Download your corrections and send them in
  (see [CONTRIBUTING.md](CONTRIBUTING.md)).
- **Sound:** quiet, and only on the ground: insects, now and then a dog, a little talk near the
  bazaar while it is busy, and rain. In the sky it is silent. It starts with your first click or
  tap; off in the menu or with `N`.
- **Hide or show the controls:** `H`. **All shortcuts:** `?`.

URL options: `?time=HH:MM` holds the sky at an Itahari time, `?weather=rain` or `fog`,
`?festival=tihar`, `holi` or `chhath`, `?place=<landmark id>` opens at a landmark, `?cam=`
reopens a shared view (Share in the menu writes them). `?light=old` shows the plain light and flat
surfaces for comparison, `?light=new` turns the new ones on where they are left out.

## How it's built

| Path        | What                                                                    |
| ----------- | ----------------------------------------------------------------------- |
| `client/`   | Vite + React UI + Three.js world (`src/{world,kit,sim,ui,i18n}`)        |
| `pipeline/` | Python (uv) offline pipeline: OSM + Overture + Google 2.5D → city tiles |
| `survey/`   | Measured street-frontage data for the chowk, used by the client         |

City data is generated by an offline pipeline that fetches, merges, measures and
classifies, then exports what the client streams in. Only its results are committed:

```bash
cd pipeline
uv sync
uv run python 02_fetch_overture.py
uv run python 03_fetch_heights.py
uv run python 04_merge_buildings.py
uv run python 05_classify.py
uv run python export_phase0.py    # → client/public/tiles/phase0.json
uv run python 06_surroundings.py  # → client/public/tiles/extras.json, textures/land.webp
uv run python 07_drone_photo.py   # → client/public/tiles/colours.json
uv run --group facades python 08_region.py  # → client/public/tiles/region.*, textures/region.webp, himalaya.webp
uv run --group people python 09_people.py   # → client/public/people/
uv run --group facades python 10_places.py  # → client/public/tiles/places.json
python 11_animals.py   # → client/public/tiles/animals.json; needs `pip install bpy` (Blender)
# in blender/, with the same bpy:
python tiles.py asphalt soil brick plaster concrete --out DIR
python tiles.py --pack ../../client/public/textures --out DIR   # → skins.webp, relief.webp
python foliage.py --out ../../client/public/textures            # → leaves.webp, palms.webp
python props.py --out ../../client/public/models/props.bin
```

What the yearly view shows is an estimate: Google's Open Buildings 2.5D reads heights from
10 m satellite pictures, once a year. It is good for the pattern of growth, not for one house.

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

Map data © OpenStreetMap contributors (ODbL). Buildings, land use and places from
Overture Maps (ODbL, CDLA-Permissive 2.0) and
Google Open Buildings 2.5D Temporal (CC BY 4.0 / ODbL). Tree heights: High Resolution
Canopy Height by Meta and World Resources Institute (CC BY 4.0). Land picture and roof
colours: contains modified Copernicus Sentinel data 2023. Hills and mountains:
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, with SRTM and GMTED2010
data courtesy of the U.S. Geological Survey. Some house colours
(`client/public/tiles/colours.json`) are adapted from
[Itahari and Itahari Chowk Drone Shot](https://commons.wikimedia.org/wiki/File:Itahari_and_Itahari_Chowk_Drone_Shot.png)
by Thulung Photo and shared under the same licence, CC BY-SA 4.0. Interface lettering: Mukta by
Ek Type and Eczar by Rosetta (SIL Open Font License 1.1). Each story names its source.

The sound of the town (`client/public/sound/city.mp3`, listed in
`client/src/world/soundClips.ts`) is made of real recordings. Crickets:
[Crickets Chirping At Night](https://soundbible.com/2083-Crickets-Chirping-At-Night.html) by Lisa
Redfern (public domain). Birds: [recording 156826](https://freesound.org/people/kvgarlic/sounds/156826/)
by kvgarlic (CC0 1.0). More birds, vehicles, horns and dogs: CC0 1.0 recordings from
[Freesound](https://freesound.org) (FSD50K) and [OpenGameArt](https://opengameart.org), collected in
[game-sound-effects](https://www.npmjs.com/package/game-sound-effects).

The people (`client/public/people/`) are made from [MakeHuman](https://static.makehumancommunity.org/)
bodies, skins, hair and clothes, released under CC0 1.0 by the MakeHuman team and community, and read
from the npm package `ara3d-data`. The local dress is cut in `pipeline/itahari_pipeline/tailor.py`.

## License

Code: [MIT](LICENSE) © Aayush Budhathoki. Map and building data keep their own licences above.

<div align="center">

_Built in Itahari, about Itahari._

</div>
