# Upgrade audit

Date: 2026-12-22. Branch: `claude/realistic-3d-upgrade`. "Before" is the code this branch started from.

## Before and after

Tokyo, high quality, 1280x720. Counts include shadow and effect passes. The map itself changed, so the camera sits in the same place relative to the taxi, not at the same street corner.

| | Before | After |
| --- | --- | --- |
| Draw calls, chase view by day | 1,818 | 481 |
| Draw calls, chase view at night | 1,538 | 498 |
| Draw calls, high aerial view | 2,552 | 533 |
| Draw calls, close-up of the taxi | 2,243 | 480 |
| Triangles, chase view by day | 133,000 | 351,000 |
| JavaScript needed to play | 4.60 MB | 3.49 MB |
| JavaScript, models and map needed to play | 8.45 MB | 7.42 MB |
| Stored by the installed app | 18.6 MB | 12.2 MB |

Sizes are uncompressed. Low quality draws 269 calls in London and 321 in Tokyo; Tokyo was measured before low quality stopped drawing the far skyline.

Pictures: [before](audit/before.jpg), [after](audit/after.jpg), [New York, London and Cairo](audit/cities.jpg). The cities picture was taken before street markings inside junctions were cleaned up.

## Passed

- Type-check, production build and 40 of 40 tests. New tests cover the canonical address, redirects and 404, structured data against visible text, city links, texture scale, lane joins at every junction of the generated layouts, and, for all four real maps, that every junction is reachable, one-way streets are respected and every pickup has a legal route that passes the passenger.
- One full ride through the real interface in each city: accept, pick up, drop off, fare paid, no console errors. New York and Cairo at 1280x720, Tokyo at 390x844, London at 844x390. Travel between stops used the test shortcut.
- Rides driven with real physics by a simple autopilot, without the shortcut: two in a row in London and New York, one in Tokyo and one in Cairo.
- Reload with the network off, and a 404 for an unknown address while the service worker is active.
- Entering and leaving VR in an emulator. The view now travels with the taxi.
- Damage, cracked windscreen and the opening door after vehicle parts were merged.

## Failed or incomplete

- **Vehicles are not realistic.** They are the old generated models with better lighting. No free, unbranded, realistic set with a suitable licence was found. `docs/VEHICLE_ASSETS.md` says what to buy and how it plugs in.
- Draw calls go slightly over the 500 target in some views: 525 at sunset, 533 from the air, 528 for the London close-up, 636 in one London sunset view. Low quality misses its target of 250.
- In Tokyo and Cairo the autopilot did not finish a second ride within seven simulated minutes. It got lost against walls or was held up by traffic. Part of this is the autopilot, but tight lanes may be hard for players too. The R key returns a stuck taxi to the road; there is no touch button for it yet.
- No photographic surface textures or sky images: polyhaven and ambientcg were blocked. Surfaces and sky are generated. KTX2 is not used.
- No specially modelled landmarks. Tall buildings are real outlines and heights with generic facades.
- The world is flat. Tunnels are left out and slopes are not shown.
- The published promo video probably still shows the inverted driving-side captions. Its source text is fixed; the video was not rendered again.

## Not checked

- **Map licence rules on the official sites.** docs.overturemaps.org, openstreetmap.org and osmfoundation.org were blocked. Credits are shown on the title screen, in the credits window and on the About page, and the map files carry the ODbL notice, but the exact wording has not been confirmed. Confirm it before publishing.
- Frame rate, on any device. The build machine has no graphics card.
- Real phones, real headsets, Safari and Firefox.
- A real Vercel deployment. Redirects were checked with Vercel's routing library and a local server.
- Sending feedback to Firebase and what Tag Manager loads: both were blocked in tests so no test data reached the owner.

## What still looks unreal

- Vehicles, above all in close-up.
- Facades repeat, and walls are flat: windows, balconies and shopfronts have no depth.
- The square around Shibuya station is an empty paved area without tracks or station details.
- Leaves at the edge of tree crowns stick out as flat pieces.
- Many building heights are estimates: about half in Tokyo, a quarter in London, nearly all in Cairo.
- Hands stay open, faces do not move, and there are nine different people. The police officer wears a dark suit instead of a uniform.
