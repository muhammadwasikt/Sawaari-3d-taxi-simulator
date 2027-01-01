# Sawari 3D Taxi Simulator

A taxi game for the browser: four cities on real street maps (New York, London, Tokyo, Cairo), nine vehicles to buy, passengers who get in, pay from hand to hand and get out, traffic rules, police, accidents and ambulances. It runs on phones and desktops, installs as an app and plays offline.

Live: [https://www.playsawari.online](https://www.playsawari.online/?utm_source=github&utm_medium=referral&utm_campaign=repo_readme)

## Run it

Needs Node 22.

```
npm ci
npm run dev        # http://localhost:3000, the game itself is /play.html
npm run build      # production build in dist/
npm run preview    # serves dist/ on port 4173
```

`npm run build:portal` makes the folder and ZIP for game portals, `PORTAL_NAME=crazygames npm run build:portal` the one for CrazyGames.

## Check it

```
npm run lint       # types
npm test           # unit tests
```

The scripts `scripts/check-*.mjs` drive the built game in Chromium (Playwright) and measure it. Build and preview first, then for example:

```
node scripts/check-limbs.mjs  http://localhost:4173/play.html              # nobody goes through the car
node scripts/check-camera.mjs http://localhost:4173/play.html cairo_nile   # the camera neither jumps nor stands in a wall
node scripts/check-smooth.mjs http://localhost:4173/play.html              # even motion at uneven picture times
```

Each file says at its top what it looks at and which arguments it takes. Three at a time are fine on four cores; run `check-budget` and `check-load` alone, because they measure time.

Without a graphics chip these checks cannot tell the frame rate on a real device. `?debug=1` shows it in the game.

## Where things are

| Path | What |
| --- | --- |
| `src/sim` | The game loop, traffic, people, jobs, police; `src/sim/scenes` the acted scenes and the driving camera |
| `src/physics` | Vehicle physics on Rapier |
| `src/3d` | City, cars, people, sky, light, effects |
| `src/ui`, `src/audio`, `src/game` | Menus and controls, sound, money and saves |
| `site` | The information pages, rendered while building |
| `scripts/cars`, `scripts/city`, `scripts/people`, `scripts/light` | The generators of vehicles, building parts, figures and skies |
| `scripts/blender` | Source project of the rickshaw |

## Read on

- `docs/AAA_PROGRESS.md`: the present upgrade, with measured numbers and open points
- `docs/AUDIT.md`: everything measured before it
- `docs/VEHICLE_ASSETS.md`, `docs/ASSET_LICENSES.md`: where models and pictures come from
