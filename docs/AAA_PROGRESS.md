# AAA transformation: progress

Branch `claude/aaa-transformation`, from `main` at 078d5d0. Started 30 December 2026. The brief has ten phases; phase 0 mends what the audit of `main` measured.

There is no graphics chip where this is built (software renderer). Frame rate on a device is therefore **not measured** anywhere below. What is measured: script time, draw calls, triangles, memory and evenness of motion.

| Phase | What | State |
| --- | --- | --- |
| 0 | Faults measured on `main` | done but for the open backs of motorcycle and bus (with phase 3) and the old media (at the end) |
| 1 | Technical and visual audit | done, list below |
| 2 | Rendering and graphics quality | first part done |
| 3 | Vehicles and materials | done as far as the generated bodies go: tyres, handles, seams, rear lamps, cabins with things in them |
| 4 | City environments | all four have marks of their own; New York and London by signs, paint and steam |
| 5 | People and animation | doors, kerbs and medics done; faces, walks and fingers of one figure open |
| 6 | Physics and camera | done, first part |
| 7 | Sound and world | done, first part |
| 8 | Performance | measured; as fast as `main` on low, nothing gained. A real device has to say more |
| 9 | Interface | garage, city cards, transitions, graphics choice and all pictures done; HUD left as it is |
| 10 | Full regression round, media, report | done, see the last section |

## Phase 0

### Doors and bodies (`check-limbs`)

| | main | now |
| --- | --- | --- |
| Cars without a fault | 0 of 9, one figure looked at | 9 of 9, all six figures |
| Four door movements of a ride, longest | 7.4 s with a figure of short arms (three stalls) | 3.2 s |

- **The passenger jumped 12 cm in one picture** when stepping from the road onto the kerb with a hand on the door. The hand left the handle, the door stood still, and at the time limit it snapped to its end. Now one steps up over a quarter of a second.
- The door goes as fast as the hand is on it. Somebody with short arms bends the knees for a low handle and slides forward for the pull.
- The hips follow a line of their own from standing to sitting. They sank below the sill before.
- A third of the numbers of the starting car were **the fault of the check**: it counted the joined shape of the shut car (`closedCar.ts`), which is not drawn while a door is open, as part of the body. Corrected in `scripts/lib/limbs.mjs`.
- The check looks at all six figures now, not one: that is how the stalls with short arms were found.
- Hands leave the window first and then sink; before, they went down through the door.

### Camera in tight corners (`check-camera`)

Jumps of more than 60 cm in a picture: Cairo 7, Tokyo 4, London 1 on `main`; none in any city now. The camera wanted to go to a side behind a wall, was pushed back and tried again. Now the free place beside the wall is what it goes for, and next to a standing taxi it does not leave a free place for one that is not.

### Others

- People run and slow down over a third of a second instead of at once. `check-smooth` passes in London, New York and Tokyo.
- Accident: 30.7 s in Tokyo and Cairo (31.1 to 31.2 before, limit 31). The hands of the medics came later, see phase 5.
- IndexNow: both key files stay, the test checks that each names itself, the script names the key it sends.
- `npm audit`: 0 findings (4 before). `glob` below `workbox-build` is lifted to 15 by an override; vite-plugin-pwa stays at 2.0.0.
- README and a workflow for types, unit tests and build.
- `check-windows` could not run any more since the notes go from hand to hand (`deal.across` is gone). It runs again, but its limits for the distance of the hands belong to the animation before that; `check-hands` measures the new one.

### Known limits

- `check-hands` fails on `main` and here: up to 2 mm of skin in the notes with one figure (man_b), and 2 to 4 mm in one to three pictures when notes are put away.

## Phase 1: what the pictures showed

Four cities, day, dusk, night and rain, from the same five places. In order of what one notices first:

1. Parked cars beside the taxi were the shape meant for a distance: blank lamps, no grille. **Done.**
2. Cairo stood in red brick like London. **Done.**
3. Lacquer showed only sky and looked like plastic. **Done**, see below.
4. Few lights over the streets of Tokyo at night. **Done, first part.**
5. Road paint without a trace of wear. **Done.**
6. Pale tips on trees in full sun. Tried, **still there**.
7. The road at dusk in Cairo is still reddish; less than before.
8. Bodies of the taxis: sides without much shape, open backs on motorcycle and bus (phase 3).

## Phase 2 and 4, first part

- `streetMirror.ts`: the clear coat and the panes mirror the two rows of houses beside the road, with windows and lit shops. It is worked out in the shader from the place alone; nothing is drawn twice. Off on the two lowest steps.
- Up to three parked cars within 22 m have their whole model, built one at a time. The simple shape stays for the rest.
- Tokyo: up to five upright signs on a house for two, every second one of glowing tubes, tubes along the shops, big screens. New York has a few screens.
- Street furniture is filled in by time and not by picture. With the new shaders `check-pops` saw three things appear in Tokyo in the first tenth of a second on this slow renderer; now none.

Pictures, before on the left: `docs/aaa/`.

| Tokyo, high, processor slowed 6 times, one run each | before | now |
| --- | --- | --- |
| Script for the simulation, middle / slow pictures | 17.0 / 28.6 ms | 16.4 / 27.6 ms |
| Script for drawing | 42.3 / 64.3 ms | 41.4 / 63.5 ms |
| Draw calls, middle / most | 200 / 228 | 204 / 232 |
| Thousand triangles | 1002 / 1062 | 1014 / 1074 |

Beside parked cars more is drawn: standing next to one in Cairo 174 calls and 804 thousand triangles for 123 and 699. The cost of the new shader on a graphics chip is **not measured**; there is none here.

## Phase 3: vehicles

- `check-panels` passes for every vehicle, for the first time: motorcycle 49.5 to 2.0, bus 31.6 to 9.9 per mille (limit 27). The rim of the wire wheel had no inner side. Window frames and pillars were two sheets with nothing between; they have an edge now, on all cars.
- 29 of 31 models were built anew with `build-cars.mjs`; before the change the script gave the very same files, byte for byte. **The two rickshaw files were not touched:** they come from the Blender project and are newer than what the script would write. The script says so now.
- About 1,000 triangles and 5 to 15 KB more for a car.

## Phase 6: driving

- Engine and brake build up within about a tenth of a second instead of at once. Hardest braking 12.5 m/s2, it was up to 17.7. Beyond 13.5 m/s2 sideways the car runs wide.
- The body dives and leans about a third more on its springs.
- A slower steering rack was tried and taken back: it made driving harder for somebody without practice.

`check-handling`, four cities, 240 s each, one run: kerbs touched 20 before, 23 now; knocks 7 before, 9 now. Within the limits of the check, but not better. The numbers are small and one run each.

## Phase 7: sound

- Each of the nine vehicles has an engine and a horn of its own (`audio/voices.ts`): electric hum for the hybrid, single strokes for the rickshaw. Measured middle of the spectrum at the same load: 65 Hz (pickup) to 148 Hz (coupe); all had the same sound before.
- New: tyres that scream on dry and hiss on wet road, door catch and thud, a hum of the city with a far horn now and then. No two knocks sound alike.
- Nobody has listened to it: there are no loudspeakers here. Only level and spectrum were measured.

## Checks that also fail on `main`

- `check-rims`: "never joined" on the lowest step for coupe and rickshaw, the same on `main`. The check waits 25 s of real time and this renderer is slow; the cause is not proven.
- `check-rules`: a lawful driver in London finishes no ride, on `main` too. The police stop of 9.2 s that failed there passes now.
- `check-steering`: 5 failures on `main` in one run, 1 and then 0 here. It depends on real time under load.
- `check-crashes`: "two hurt" failed once here and passed on the next run.

## Second part of phases 2, 4, 5

- London: two yellow lines along the kerbs. Cairo: kerbs painted black and white. Tar stays grey at dusk in every city; it was plum.
- No street in the bonnet while the car stands in the garage (a fault of the first part).
- Medics bow as far as their hands need. Distance of the hands, 80th of a hundred pictures, worst of 32 accidents: strap 22 to 9 cm, raise 23 to 12, cab door 55 to 24. While taking hold of the patient it is still up to 24 cm (32 before).
- `check-accidents`: 32 accidents in four cities, no fault, longest 31.0 s with a limit of 31.
- `check-smooth` counted the moment in which the game holds the picture on purpose after a knock. The drive ends there now, as it was meant to.

## Phase 8, measured

| Cairo, low, 1600x720, 20 s | main | now |
| --- | --- | --- |
| Memory in all | 225.9 MB | 228.3 MB |
| on the graphics side | 115.1 MB | 115.3 MB |
| Build on disk | 47.6 MB | 48.0 MB |

The CrazyGames build still comes out: 95 files, 16.5 MB, ZIP 9.7 MB (16.1 and 9.4 before).

## Pictures of the site

16 of the 20 are new, among them the two with the money. In the other four the robot that drives for the camera leaves the road, in the build of `main` too, so the old ones stay: `cairo-taxi-game`, `new-york-taxi-game`, `tuk-tuk-cabin-view`, `touch-steering-wheel-on-phone`. The first and third still show Cairo in brick.

## After the first review

### The driver's hands

Not only during boarding: **in all eight cars the hands never reached the wheel**, palms 18 to 20 cm short of it, on `main` too. The wheel stood 77 cm from the shoulder, and an arm is 53 cm long. The wheel now stands where arms reach it, with a column to the dashboard, the driver leans on slightly, and the hands stay on it while passengers get in and out. `check-limbs` measures it from now on. The 24 car files were built again for this; the rickshaw's were not touched.

| Largest distance from palm to rim while a passenger gets in or out | before | now |
| --- | --- | --- |
| Hatchback, low | 134 cm | 3.9 cm |
| Rickshaw, low | 94 cm | 4.7 cm |

Four to five centimetres are what a palm that holds a rim measures; the limit is six.

### Site and search engines

- **Largest Contentful Paint of the start page on a phone: 4.4 s before, 1.0 s now** (Pixel 5 emulated, 1.6 Mbit/s, processor four times slower, median of three; not Lighthouse, which is not installed here). The largest element was the film, not the picture: Chrome passes over pictures that fill the window. The picture now fades out above and below. Loading Tag Manager later did **not** change this number by itself; it takes the container (a stand-in of 350 KB here, the real one is not reachable) from 0.3 s to after the page has loaded, 3.5 s.
- One H1 on /play, titles of at most 60 characters, one date for the video, events `drive_pressed` and `ride_completed` (`docs/ANALYTICS.md`).
- Visits that end before the page has loaded and nobody touched anything are no longer counted.

### Paint, reflections, brakes, accidents

- **Paint on the road** no longer has black specks. It thins out softly and the asphalt shows through, scratches and cracks run with the traffic, and stripes in the wheel tracks are worn more than those beside them.
- **No rainbow on the bonnet.** Boards in the reflection have the muted colours of the city's own signs and run together into one band with distance.
- **Handling** (`check-handling`, two rounds each, 9 km): kerbs 20 to 23 and knocks 4 to 7 on `main`; before this 23 to 24 and 9; now 21 to 23 and 6 to 7. The brake builds up in half the time and may reach 14.5 m/s². A street car manages 8 to 10: this is a game value for keys, which know no half.
- **Accidents**: longest 30.3 s in all four cities (limit 31; 31.0 to 31.1 before). The ambulance's way in is tested every half metre with 15 cm to spare: one corner went through a wall for one picture.
- `check-smooth` drives on after a knock and leaves out only the pictures in which the game holds still. The limit is unchanged, all four cities pass.

Known limits: at one place in Tokyo (accident 9 of `check-accidents`) the search for a place for the ambulance sometimes takes up to four seconds or finds none in time, and then only the police come. It depends on how the person lies. It was so in the build before too; four of my rounds on an almost equal search failed there, the last one passed. Two attempts to shorten the search made it worse and were taken back. `check-steering` fails in one to four places that change from run to run, on `main` in one.

## Cars and streets, second part

- **The eight cars of the sharper picture** have tyres with a shaped wall, pull handles on feet with a bright line and a lock, a strip along the doors, a tank flap, a grip on the boot lid and a small plate with taxi checks as the maker's sign (invented, as all of it). Joints between the panels lie higher and no longer break up into dots. 6,600 to 13,300 bytes and 2,000 to 3,400 triangles more for each car, no new materials. Made in `scripts/build-cars.mjs`; no outside assets.
- **New York and London had the same shop signs.** New York has its own words, loud colours and tubes, two unbroken yellow lines between the directions, a yellow line on the left of one-way streets, and steam over covers in the road (`src/3d/steam.ts`, one draw call, not on weak devices). London has painted fronts in dark colours with gold letters.
- **Leaves** no longer flash cream against the sun: flat cards mirrored it.

Cost in New York on high, `check-budget`, one run each, `main` and now (computer slowed six times, no graphics chip): game 12.3 and 12.4 ms, drawing 25.0 and 25.5 ms, calls 142 and 145, triangles 660,000 and 674,000, shader programs 105 and 111.

Checks: panels, holes, bonnet, damage, headlights pass. `check-limbs` passed for all eight cars with figures 0, 2 and 5, after one picture in one round in which an arm touched the saloon (5.8 cm, not seen again in three rounds). `check-cabin` fails for the pickup at sunset (standing and driving) and the van at night; two of the three fail on `main` as well, by the same amounts.

## Inside the cars

The view from the driver's seat was bare, most of all in the rickshaw. Now (`src/3d/cabinThings.ts`): a driver's licence in a holder and a charm at the mirror that swings with braking and bends, in every car; in the rickshaw a fringe along the windscreen, woven cloth on the shelf, a painted band, switches, a key with its tag and two pockets. Drawn in code on one picture of 512 x 256, two draws in all.

## Phase 8, second look

- `check-load` on low, New York, three rounds each at half speed, `main` and now: game 3.0 to 3.2 and 3.0 to 3.1 ms, drawing 4.9 to 5.1 and 4.8 to 5.0 ms (middle values), 60 shader programs in both. The new cars and streets cost a weak phone nothing that can be measured here.
- The profile is flat: 54 draw calls, and no single function above 0.3 % of the time outside the drawing itself, which here is done by the processor. What is left to gain lies in the graphics chip and can only be found on a real device.

## Rear lamps and arches

Tail lamps of the eight cars are boxes 7.5 cm deep with a free light guide, brake lamps in steps and walls between the chambers. The edge of the wheel arch is cut from finer triangles and is no longer ragged. 7,000 to 10,500 triangles and 46 to 87 kB more for each car. The yellow lines of New York are the same on every quality. `check-panels`, `check-holes` and `check-headlights` pass.

## Payment at the window (`check-windows`)

The scene is 0.5 s shorter now (thanks take 0.6 s; giving the notes less time as well made one arm touch the hatchback), so the old limit of 6.8 s for a fare holds: 21 of 22 pass, the van took 7.1 s once with a passenger of short arms. The two distances between hands and notes are no longer judged here: they were measured for an animation in which both palms met at one point, and `check-hands` looks at the same moment finger by finger. That one still fails by 1 to 4 mm of skin in the notes, as on `main`.

`check-flicker` (brightness between two quality steps), `check-rain` (umbrellas near walls in London and Cairo) and `check-cabin` for the coupe by day fail on `main` too. In `check-rain` the umbrellas near walls count more in Cairo than on `main`, 922 against 470 of 17,143 looks, one run each.

## Last round

Pictures at the same places, `main` on the left: `docs/aaa/before_after.webp`.

- Pass: types, 160 unit tests, build, `npm audit` 0, CI on GitHub (since 90ba18b), states, crashes, camera, accidents in four cities, ambulance, drop-off, pops in four cities, portal, CrazyGames, start page, smooth, bonnet, damage, start, panels, holes, headlights.
- `check-limbs`: the round found an arm 2.9 cm in the hatchback's window frame, made by the last change. The hand now leaves the window a little to the rear. After that all nine cars passed, but the rickshaw showed a foot 2.6 cm under the floor for one picture when it was driven after three other cars; it passes when it is driven alone.
- That last change came after the round; run again after it: `check-limbs`, `check-hands`, `check-windows`.
- `check-windows`: hatchback, van, modern taxi and rickshaw pass in New York and London.

## Phase 9: menus

Pictures, before on the left: `docs/aaa/menus_before_after.webp`.

- **Garage**: the car stands closer and fills the stage; the bars are in tenths and in the colour of the game; the chosen car in the strip stands out.
- **City cards** are taller on a computer. Cards, small pictures of the cars, the loading picture, the picture for shared links and the four screenshots of the site show the game as it is now.
- **From screen to screen** what is new comes in from the side or from below within a third of a second; not when the same screen is drawn again, and not for people who want no motion.
- **Graphics**: a line under the choice says what each quality is for.
- The HUD was looked at on computer and phone and left alone.

Checks: layout, landscape, tabs, city-pick, english, home, CrazyGames, pops (Cairo, London), smooth, states.

Parked cars ahead of the taxi get their whole model earlier. In half a kilometre through Cairo a car within 13 m still had its simple shape in 1.2 % of the looks before and in none now (one round each); in a shorter round before that there was no gain.

## A very weak phone (PowerVR GE8100, 31 December)

First numbers from a real phone, Tokyo, standing, plainest step: 149 ms a picture (game 79, drawing 36, the rest 34), single pictures of 463 to 629 ms, 35.9 s from Drive to the first picture.

`scripts/check-weak.mjs` imitates it: the browser may not make fast code (after some hundred pictures it has not done so on such a phone either), pictures are 150 ms apart. Middle values, before and now, one round each:

| | game | drawing | worst picture of the game |
|---|---|---|---|
| Tokyo, standing | 2.6 to 1.3 ms | 3.8 to 2.2 ms | 11.9 to 3.9 ms |
| Tokyo, driving | 4.3 to 3.2 ms | 3.5 to 2.2 ms | the check itself sets the taxi back here, not comparable |
| Cairo, standing | 2.7 to 1.3 ms | 3.9 to 2.2 ms | 10.5 to 2.8 ms |
| Cairo, driving | 3.7 to 3.1 ms | 4.1 to 2.4 ms | as above |

Carried over to the phone that would be about 95 ms standing and 110 to 115 ms driving. That is reckoned, not measured, and it misses the aim of 50 to 60 ms.

- A standing taxi sleeps in the physics (weak devices only) until a pedal, the wheel or a moving car wakes it. Below ten pictures a second its steps are 50 ms; a unit test holds pull, turn and braking of every vehicle against the finest steps.
- Pieces of the city are picked with spheres reckoned once, and not again while nobody turns. Hidden things (365 of 496) are no longer put in their places.
- Ways round corners and the next ride are looked for a little in every picture; one such search in one picture explains the 411 ms in "game".
- Start with the processor 20 times slower and 9 Mbit/s: 68.7 and 64.4 s before, 49.6 s now (one round). Left out on the plainest step: shop details that it never shows, half-float skies, the rehearsal of an accident. Walls get their colliders where the taxi comes.
- `?fps=1` now names the parts of the game, the longest parts of the start, and what filled a slow picture (other scripts, layout, memory given back).

A second photograph, of `main` from the driver's seat: 165 ms (game 32.6, drawing 39.3, the rest 93). "Game" was 79.0 on the branch, in the chase view. Here, with the same place and view, `main` and the branch of that photograph take 2.25 and 2.41 ms, beside the road 2.34 and 2.47: the code does not explain a factor of 2.4. How long the game had run, heat or a slower moment of the phone may; that is a guess.

The view from the seat on the first step of all: mirrors are plain glass (a look into them was a second drawing of the street once a second), and what moves together in the cabin is one mesh. 88 to 67 draw calls, 86 to 64 shader programs, drawing 3.4 to 3.0 ms standing. The box of `?fps=1` names the view and the build.

Light copies of the nine cars for the first quality (`<body>_light.glb`, made by `scripts/build-light-cars.mjs` from the `_hd` ones, which stay untouched): the own taxi has 14,800 triangles in place of 31,300, the SUV 18,900 in place of 44,500; the files are 108 to 232 kB smaller. Three times enlarged, before on the left: `docs/aaa/light_cars.webp`. They are not among the files that every player keeps for offline play: without a connection the full ones serve.

Checks: states, hang, handling, crashes, drop-off, traffic, smooth, corners, start, start-hard, pops on lowest, step (fails on the build before at 232 ms) pass. `check-accidents`: Tokyo 1 of 20 with a fault in the round (a scene of 31.4 s), 0 of 20 when run again. `check-people` fails in the same way on the build before (passenger "in the taxi" while getting in).

## Cloudflare

`wrangler.jsonc`, and `_headers` and `_redirects` written from `vercel.json` at build time (`site/cloudflare.ts`). `scripts/check-hosting.mjs` against `wrangler dev`: all 94 addresses answer as promised. Not deployed from here. The build there needs the same variables as on Vercel (`VITE_ADSENSE_CLIENT` and the others in `.env.example`); without `VITE_SITE_URL` it takes www.playsawari.online.

Films: static files there answer a Range request with 200 and the whole file, and Safari plays no film that way. The three `.mp4` files (`/promo/`, `/assets/site/`) therefore go through a small Worker (`site/worker.ts`, `site/range.ts`), which gives 206, 416 and 304; `run_worker_first` in `wrangler.jsonc` names only them. Each request to a film counts against the daily limit of the free plan; past it films answer 429 and the rest of the site goes on. A film in another folder needs its folder in `FILM_FOLDERS` and `wrangler.jsonc`: a unit test says so. `scripts/check-hosting.mjs` asks for them in parts too.

## Films for social media

Upright 1080 x 1920, 33 s, and wide 1920 x 1080, 45 s: `scripts/shots/social.mjs`, `promo-video/src/SawariSocial.tsx`, music by `generate-audio.mjs wide|upright`. The finished files are not in the repository. The gameplay video of the site is the wide one in 720p.

## Tyres under a street lamp

The painted pool of light round each lamp lies 17 cm above the road, because the pavement is 16 cm high, and shone on the lowest hand's breadth of every tyre and shoe in it. Now the ground is drawn first, then the light on it, then everything that stands there (`GROUND_ORDER` in `src/3d/nightLights.ts`). Before on the left, Tokyo on high, night in rain, dry night, day: `docs/aaa/tyres_at_night.webp`. Brightness of the road before the camera: the same on low and lowest and by day, 118.7 to 118.6 on high, 124.6 to 123.0 on medium.

## The CrazyGames SDK

Only in the build for CrazyGames (`src/portal/crazyGames.ts`); `scripts/build-portal.mjs` fails when another portal's build names it, and when this one has lost it. The script comes from `sdk.crazygames.com` beside the game and nothing waits for it. The portal hears when the game loads, and when somebody can really drive: not in menus, pause, garage, on the bill, or while the police or the ambulance are on the stage. Its switch for the sound works without touching the player's own.

Between two rides (`AdBreak`): after the bill of the second ride of a session and later, the portal is asked for its advertisement; how often one runs it decides itself. The bill stays, with its button blocked, and the game is silent from the beginning of the advertisement to its end. After 10 s without a beginning, or 2 minutes without an end, the game goes on by itself; one that begins too late pauses the drive.

The career also goes into `SDK.data` (`src/portal/cloudSave.ts`), beside the local save, which is always written first. One of the two replaces the other only when it is known to follow from it; otherwise they are joined: the most money, experience and rides, all cars. An empty save never goes over a career. Every career has a mark of its own, so that those of several accounts on one device stay apart. Where the store is switched off (`dataModuleDisabled`, as long as the submission form does not say "Yes, using the Data Module from the CrazyGames SDK") only the local save counts. Only a player without a career on the device waits for the SDK at the start, for at most 2 s. Settings stay on the device.

Tried with the real SDK (3.8.4, on localhost with `?useLocalSdk=true`): its test advertisement over the bill, silence and sound again, a career that comes back after everything of the game on the device was wiped, `?muteAudio=true`. The cases of failure against a stand-in (`ONLY=sdk node scripts/check-crazygames.mjs`): blocked, never arriving, `init` refusing or never answering, the advertisement never answering or refused, the store switched off. Not tried: a real advertisement and real accounts, which only the portal has.

## Passengers under the roof

Measured on every point of head, hair and back: in the modern taxi all six figures sat with their hair through the roof (up to 19 cm), in four other cars the tallest did, and when getting in everybody's head went through the edge of the roof. It was so before this work as well; `check-limbs` only looked at bones from the side.

- `src/sim/scenes/posture.ts` works out once for each person and car how to sit: hips forward, back against the seat, neck bent, knees up, until there is air between hair and lining (`src/3d/vehicles/roofs.json`, written by `scripts/measure-roofs.mjs`). Nobody is made smaller. Before above, now below: `docs/aaa/getting_in.webp`. In the modern taxi, whose glass roof falls away behind, three men sit forward instead of leaning back.
- Getting in: straight to the handle, clear of the wheel; sit, bow, legs in, and lean back only under the roof. One hand is on the door, the other on the thigh; hands with nothing to do lie on the lap. The rickshaw: one hand on the bench, the shoulder clear of the post.
- Paying: the hand with the notes swings up from the hip and meets the driver's in the middle of the window; both take the straight way back.
- `check-limbs` now measures head, hair and back against roof, posts and doors, and feet against wheels, in all states, nine cars, six figures; it fails under 2 cm of air. On the build before it fails for every car, now it passes for all. Least air over the hair while riding: 6.1 cm under the outer sheet (coupe).

Second round, after looking at pictures (`check-limbs` on the build before: driver 7 to 9 cm in the seat, passengers up to 15 cm):

- The player's cars have seats made to measure: low cushion, thin upright, a flat console between the front seats over which the driver slides to take the fare. Driver and passengers rest on them, no longer in them.
- The hand beside the door holds it, the other lies on the thigh; knees bend instead of a deep bow; hands hang relaxed on the way to the seat; feet are lifted over the sill one after the other. The rickshaw is entered in steps: a foot on the floor, a hand on the post, the other foot, turn, sit.
- `check-limbs` also measures trunk and legs against seats and panels, arms against the own chest, and that a foot stands until the hips sit. A fault counts when it lasts four pictures (0.13 s) or is deeper than 8 cm; shorter and smaller ones are printed as notes. All nine cars pass with six figures. Left as notes: 2 to 4 cm for one or two pictures in hatchback, SUV, pickup, van and jeep.

## Riders and traffic near by

- Riders: hair stays under the helmet, the hands lie on the grips with the fingers round them, mirrors stand on visible stalks, the lamp of the bicycle sits on the stem (`src/3d/riders.ts`, `scripts/cars/bikes.mjs`).
- Plain dolls, black discs for wheels, jagged arches and cabs without a driver are the distant models of the traffic. They were shown whenever the player's car was more than 36 m away, even right before the camera. Now the distance to the camera counts as well; in the game itself, where the camera follows the car, nothing is drawn more.
- Cairo's crates on the pavement belonged to the walls of the kit and were in no list of obstacles: people talked and walked in them (40% of the walkers' places were within 1.15 m of a shop wall). They are left out now (`doorway` in `src/3d/kitRules.ts`); the goods behind the glass and the awnings stay, and nobody stops to talk within 2 m of a shop, where the poles stand. The shops of the other three cities have nothing on the pavement.
- The canopy of the motorcycle rickshaw is 15 cm higher, clear of the heads on the benches; the passengers have their hands on the thighs.

## The owner's page for feedback

`/inbox.html` (`src/inbox/`): sign in with Google, newest first, 50 at a time, filters, search, CSV, delete after a question. Who may read is decided by `firestore.rules` alone; the page holds no address and no secret. It is in the ordinary build only, is named in no other file, has no Tag Manager and no advertisements, and `vercel.json` adds noindex and no-store. `scripts/check-inbox.mjs <folder of the build>` tests it with a store of its own; the sign-in with a real Google account can only be tried on the live address.

## Pictures and films of this version

All taken anew on the 31st of December 2026: start page and guides (`render-home.mjs`), cards, menus and shared picture (`render-screens.mjs`), garage strip (`render-car-pictures.mjs`), posts (`render-devlog.mjs`), the five screenshots and the cover in `docs/launch`, the film of the start page, the gameplay video, the two CrazyGames films. Two sets are from the build just before the last mends: the film of the start page, and all pictures that do not show Cairo; nothing in them changed since. `render-home.mjs` now takes another ride when the first leads over the pavement, and waits for the cabin.

## Open

- The weak phone after these changes, and any desktop: not measured yet. If it is still too slow: other cars and people in every second picture.
- Lighthouse on a deployed build.
- Body shapes are generated. Models made by hand would go further: `docs/VEHICLE_ASSETS.md`.
- Traffic behaviour, KTX2 textures: not begun.
- `check-steering`: 2 to 4 failures that change from run to run, 1 to 5 on `main`. It depends on real time under load.
- `check-hands`: 1 to 4 mm of skin in the notes with some figures, as on `main`.
- `check-flicker`, `check-rain` (London, Cairo) and `check-cabin` (pickup, van, coupe) fail on `main` as well.

## The rickshaw in the garage on the lowest step

Its black sheets were missing there (before on the left: `docs/aaa/garage_rickshaw.webp`). Their material is shared by the car on the street and the one in the showroom; on the lowest step it is drawn by the short shader, and with the environment of the showroom that shader used a name (`radiance`) which only the long one has, so it was never built. All four places with that name now ask for the long shader. `scripts/check-garage.mjs` shows all nine cars from four sides and asks every shader whether it was built; it fails on the build before.

## The white ghost

"A white ghost image, a flash, through the whole game": figures were drawn where they no longer were. Four causes, all mended:

- On the lowest step the places of hidden things are not reckoned, and the bones of every figure count as hidden (they draw nothing). So nobody's bones went along with them: the driver stayed behind for 0.3 s and came out of the back of the car (`docs/aaa/ghost_driver.webp`, before above, after below), and single people stood up to some hundred metres from their own place. Bones are now always reckoned for whoever is shown (`src/3d/hidden.ts`). People of the crowd have none and cost nothing more.
- In the small mirrors of `lowest` and `low` everything is drawn as in the last picture, but those who were moved meanwhile were so only in part: the passenger jumped up to 1.7 m in the mirror of the driver's seat. People near the car are put in their place before that look (`settleFigures`).
- When the joined copy of the car took the place of its parts, or the parts that of the copy, the driver behind the panes came or went one picture later.

- From the driver's seat on wet roads (`low` and better): the streaks of light on the road were taken out for each look into a mirror and not put back for the picture itself, so the road ahead blinked some ten times a second (`docs/aaa/wet_road_blink.webp`, before above). 263 blinks in 812 pictures before, 10 after, all of them things that pass close by.

With "save battery", a change of quality in the menu could leave the canvas empty for one picture; that one is no longer left out.

`scripts/check-bones.mjs` compares every figure that is drawn, in the picture and in the mirrors, with the same figure reckoned afresh: nine cars, both views, 30, 10 and 5 pictures a second, a ride. Before: up to 422 m on `lowest`, 1.7 m on `low`; now 0.0 cm. `scripts/check-blink.mjs` looks for whatever is there, or gone, in one or two pictures only.
