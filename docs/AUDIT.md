# Upgrade audit

Date: 2026-12-23. Branch: `claude/realistic-3d-upgrade`. "Before" is the code this branch started from. The sections follow the order of the work, so early ones describe the game as it was then; what is open today stands at the end.

## Before and after

Tokyo, high quality, 1280x720. Counts include shadow and effect passes. The map itself changed, so the camera sits in the same place relative to the taxi, not at the same street corner.

| | Before | After |
| --- | --- | --- |
| Draw calls, chase view by day | 1,818 | 440 |
| Draw calls, chase view at night | 1,538 | 458 |
| Draw calls, high aerial view | 2,552 | 460 |
| Draw calls, close-up of the taxi | 2,243 | 366 |
| Triangles, chase view by day | 133,000 | 370,000 |
| JavaScript needed to play | 4.60 MB | 3.42 MB |
| JavaScript, models, photos and map needed to play | 8.45 MB | 7.37 MB |
| Stored by the installed app | 18.6 MB | 10.6 MB |

Sizes are uncompressed. Low quality, at night in rain, draws between 188 (Cairo) and 210 (Tokyo) calls; the target is 250.

Pictures: [before](audit/before.jpg), [after](audit/after.jpg), [New York, London and Cairo](audit/cities.jpg), [the vehicles before (left) and after (right)](audit/cars.jpg).

### After each phase

| | Tests | Tokyo, chase view by day, high quality |
| --- | --- | --- |
| Phase 1 | 22 of 22 | not measured |
| Phase 2 | 26 of 26 | about 1,100 draw calls without effects |
| Phase 3 | 43 of 43 | 474 draw calls with effects |
| New vehicles | 45 of 45 | 440 draw calls with effects |
| Garage and menus | 52 of 52 | not affected |

## Passed

- Type-check, production build and 52 of 52 tests. New tests cover the canonical address, redirects and 404, structured data against visible text, city links, texture scale, lane joins, traffic pulling away at any frame rate, the body's movement on its springs, and, for all four real maps, that every junction is reachable, one-way streets are respected and every pickup has a legal route that passes the passenger.
- One full ride through the real interface in each city: accept, pick up, drop off, fare paid, no console errors. New York and Cairo at 1280x720, Tokyo at 390x844, London at 844x390. Travel between stops used the test shortcut.
- Four rides in a row in every city, driven with real physics by a simple autopilot, without the shortcut. Simulated time: Cairo 6:07, Tokyo 11:00, New York 12:44, London 13:39. When stuck, the autopilot reversed, then used the "Stuck?" function; see below for how often.
- The "Stuck?" touch button at 390x844 puts a taxi from the pavement back on the road. It picks the lane that leads along the route.
- Road markings seen from above at each city's starting point: no crossings on top of each other, and no stop lines on the stripes.
- Two minutes of traffic at 60 frames per second: every car kept moving in every city, and none jumped sideways.
- No post, tree or pillar stands on a road in any city.
- Map credits checked against OSMF's guideline for games and Overture's attribution page. They appear on the title screen, in the credits window and on the About page, with the ODbL notice beside the data.
- Reload with the network off, and a 404 for an unknown address while the service worker is active.
- All nine vehicles a player can own, built as the player's car: paint colour, dents, cracked windscreen and wheels. The opening rear door, damage and repair were also checked in pictures, on the starting car.
- Steering wheels, wheel spin, brake lamps, indicators, body pitch and roll, field of view, and engine, tyre and wind levels while driving, read from the running game. With the same traffic, the autopilot's rides were identical before and after the new vehicles, so handling, grip and collisions did not change. Its times changed afterwards, when the mix of traffic did. **Nobody has listened to the new sounds.**

Bugs found by the autopilot and fixed: routes that ended before the passenger's street, signal posts standing in the road, and stopped traffic that could never pull away. The traffic fault hit lorries at 30 frames per second and would have hit every car at 60. The return-to-road function also used to leave the taxi facing away from its route.

## Vehicles after the owner's reference photos

Four vehicles were rebuilt as a trial, from a written description of the photos. Each picture shows the vehicle from behind, front three-quarter, side, in the normal game view, and at night from both ends:

- [Hatchback](audit/trial-hatchback.jpg): short high bonnet, almond lamps, mesh grille and lower intake, round fog lamps.
- [Modern taxi](audit/trial-modern-taxi.jpg): closed nose, split lamps, black roof falling to a short tail, large two-tone wheels, coloured calipers.
- [SUV](audit/trial-suv.jpg): wide hexagonal grille with wavy slats, slim lamps, side air slots, skid plate, roof rails.
- Rickshaw in [yellow and blue](audit/trial-rickshaw-yellow.jpg) and [black and yellow](audit/trial-rickshaw-black.jpg): separate mudguard, visible fork and springs, upright windscreen, stalk mirrors, cloth roof.

The other twelve still have their earlier shapes. Traffic paint is now mostly white, silver, grey and black, and rickshaws drive only in Cairo.

Known differences from the description: the yellow rickshaw should have rectangular lamps but shares the round ones, the hatchback's side glass runs further back than on a small city car, and body panels are still simpler than on a real car.

## Garage

[Pictures](audit/garage.jpg): computer, phone upright, phone sideways, and Arabic.

Faults found before: one click bought a vehicle without asking, looking at a vehicle was not possible without buying it, and changing vehicles moved the taxi to the start of the city even with a passenger on board. All three are fixed.

Checked by clicking through the built game, starting with 5,000 credits at level 3:

| Step | Result |
| --- | --- |
| Look at owned, unowned and locked vehicles | Shown in 3D, wallet unchanged |
| Buy, then cancel | Nothing charged |
| Buy with a double click on the final button | Charged once, one entry in the wallet history |
| Too little money, or level too low | No buy button; the missing amount or the level is shown |
| Drive the new vehicle | Taxi stays where it was |
| Change vehicle during a ride | Refused with a message, ride and position unchanged |
| Repair, upgrade and paint | Applied and saved |
| Reload the page | Save identical |

No console errors, no control smaller than 44 px, and no sideways scrolling at 1280x720, 1024x768, 844x390 and 390x844. Vehicle names and descriptions are in English in every language. Pinch zoom and swipe were not tried on a real phone.

## Menus and driving display

[Computer](audit/ui-computer.jpg), [phone and Arabic](audit/ui-phone.jpg).

Every screen was redrawn in one style: loading, title, cities, career, settings, more, credits, feedback, install, driving, pause and ride result. New are a picture for each city, missions with progress, a ride result that counts up with stars and unlocks, four hints during the first ride, menu sounds, and moving through menus with the arrow keys or a gamepad.

Faults found and fixed on the way:

- The career screen compared total XP with the needs of one level, so its progress was wrong.
- Escape inside a menu opened from the pause screen started the game again.
- Enter on any title entry started driving instead of opening that entry.
- Changing cities was possible with a passenger on board. It is now refused with a message.

Every button was pressed once in the built game, 62 at 1000x620 and 68 at 844x390 with touch. All did something except four, as intended: three settings that were already selected, and sending an empty feedback form. Buttons that load another city or change graphics quality were left out of this run. No console errors.

Screens were looked at in 1280x720, 1024x768, 844x390 and 390x844, in English, Arabic and Japanese. No control is smaller than 44 px and nothing overlaps while driving. Spanish and French menus were not looked at screen by screen.

Not checked: a real gamepad, a real phone or tablet, and a screen reader. The translations were written without a native speaker. Street names, city names, vehicle descriptions, police dialogue, the credits and the feedback form are English in every language.

## Landscape and installing

[Pictures](audit/landscape.jpg) from an emulated phone held upright.

On phones and tablets the first tap opens full screen and locks the screen in landscape. Where the browser cannot do that, as on iPhones, the whole game is turned by 90 degrees while the phone is upright. Desktop windows and the information pages are unchanged.

| Upright 390x844 touch screen | Lock works | Lock refused | No lock, no full screen |
| --- | --- | --- | --- |
| Whole game shown in landscape | yes | yes, turned | yes, turned |
| Pedal, garage drag and scrolling follow the player's view | yes | yes | yes |
| Leaving full screen pauses; the next tap restores it | yes | yes | not possible |
| Turning the phone does not turn the picture twice | not applicable | yes | yes |

The lock and full screen were simulated in the test browser. **A real Android phone and a real iPhone still have to be tried**, including tilt steering, the back gesture and the notch.

Installing: the game no longer holds back Chrome's own install banner, and its own banner and title button are gone. Chrome decides when to show it. One entry under More remains where the browser can install, and steps for iPhones. Chrome's installability check reports no errors and the manifest has none; it now has a description, six screenshot entries and full screen first. The icons are now rendered from the game's own taxi by `scripts/render-icons.mjs`; see [all sizes and masks](audit/icons.jpg). The credentials flag on the manifest link was removed: it only matters behind a login. Whether the More entry still works after Chrome's own banner has been shown could not be tested here; if Chrome refuses, the steps are shown instead.

A fault was found on the way: a browser tab in full screen was taken for the installed app, which would have hidden the install entry for good.

When a new version is ready, the title screen offers it. It never interrupts a ride.

## Sounds to be listened to

Every sound is made by the game itself. Their levels and timing were checked in the code and the running game, but **nobody has heard them**. Please listen to:

1. Engine: standing, pulling away, changing gear, full speed; in a small car, the rickshaw and the sports car.
2. The same from the driver's seat, where outside sound is muffled.
3. Tyres and wind on the road, in rain and beside the road.
4. Horn: a short tap and a long press on the wheel, the horn button, the H key.
5. Light and hard collisions.
6. Police siren and the fine.
7. Pick-up, fare, buying in the garage, and the menu clicks.

## Streets with real depth

[New York before and after](audit/city-new-york.jpg), [London](audit/city-london.jpg), [Tokyo](audit/city-tokyo.jpg), [Cairo](audit/city-cairo.jpg), [from the driver's seat](audit/city-drivers-seat.jpg). The street maps and the outlines of the buildings are unchanged.

- Walls that face a street carry a thin skin of modelled parts. New York: sash windows, fire escapes, cornices, striped awnings, water tanks. London: glazing bars, stucco surrounds, corner stones, balustrades, timber shopfronts, columned doors with railings, chimneys. Tokyo: balconies with washing, coolers, outside stairs, lanterns and tiled eaves, vending machines, bicycles. Cairo: louvred shutters, balustrades and iron balconies, cloth shades, fruit stands, dishes and drums on the roofs.
- Behind near panes is a calculated room. Shops hold what the word over the door says: books, flowers, cloth, jars, or a menu board over a counter.
- The parts are built and shaded in Blender (`scripts/city/`), 220 to 290 KB for each city, loaded after the game has started. Each part of a wall has a light twin for some way off.
- A game now starts in a street with houses on both sides; Tokyo and Cairo used to begin beside empty squares.

One view at the start of each city, 844x390:

| | low | medium | high |
| --- | --- | --- | --- |
| New York | 254 calls, 190k triangles | 395, 290k | 395, 342k |
| London | 198, 153k | 205, 260k | 205, 397k |
| Tokyo | 236, 228k | 374, 334k | 374, 506k |
| Cairo | 271, 200k | 342, 287k | 339, 396k |

The textures in the scene come to about 62 MB at low and 125 to 130 MB at medium and high, counted from their sizes.

**What it costs.** Time to draw one picture with a software renderer, 640x360, medium, at the same place in the build before this work (135f967) and now. It stands in for the work per pixel; it is not the speed of a phone.

| | before | now |
| --- | --- | --- |
| New York | 135 ms | 132 ms |
| London | 131 ms | 138 ms |
| Tokyo | 130 ms | 130 ms |
| Cairo | 120 ms | 115 ms |

At low, by the same method, the new build took 115 ms in New York (before 118), 112 in London (115), 112 in Tokyo (118) and 89 in Cairo (113).

The single readings vary by about 5 ms, in London before by 14. High costs 20 to 40 percent more than medium; the automatic quality gives up the rooms and small pieces first, then resolution. Script time per step rose from 0.35 to 0.44 ms in New York; cells that go out of sight are hidden as a whole, so nothing is counted anew in every picture.

Not done: parked cars. No street has a parking lane beside the lanes the traffic uses. The highest floors keep painted walls, and the change can be seen from a tall camera.

## Steering

[Pictures](audit/steering.jpg). `node scripts/check-steering.mjs <url>` holds several fingers on the screen at once and tries all three ways of steering, from behind and from inside: 57 checks. The mathematics of the wheel and of the tilted phone have 13 unit tests.

- **What was wrong.** Tilt did nothing until an unexplained button was pressed, used an angle that jumps when the phone stands upright, and depended on how often the phone reports. The wheel was drawn anew with every change of the display, which took it out of the player's hand, and it jumped to the middle when released.
- **Tilt** starts and centres itself with every start and after a pause, reads the direction of gravity instead of the raw angles, works in both landscapes and on a turned stage, and follows with the same delay on every phone. A refused or missing sensor is explained and the arrows come back.
- **Wheel** follows the finger exactly, half a turn each way, and returns by itself, faster at speed. A tap or a longer press on its middle is the horn.
- **Inside view with the wheel**: the player turns the car's own wheel, or the rickshaw's bar by its grips, and the driver's hands are not on it. Pedals, P and return-to-road stay beside it.
- **P**: a tap parks until the accelerator is used; held, it is a handbrake.
- Settings have a page of their own for the camera, and under Controls a line about each mode, the sensitivity, and a place to try it.

Not tested: a real motion sensor. The poses of the phone are calculated, so the feel in the hand, the sign on unusual tablets and the iPhone's permission question need a real device. Pedals are on or off, without pressure.

## More vehicles

[Shapes](audit/vehicles-side.jpg) and [traffic in Cairo and New York](audit/traffic-types.jpg), generated by `scripts/build-cars.mjs`; no real model is copied.

- Hatchback with a shorter cabin and higher roof; SUV with a higher body and more air below; modern taxi with a bonnet crease and one black panel for the lower lamps; small upright saloon; boxy micro-van with the driver over the front wheels; coupe in the family of the electric fastback.
- Ambulance: one-box high-roof van with a red swoosh, light bar and rear doors that open for the stretcher. New York has a pickup cab with a tall square box instead.
- [Both ambulances](audit/ambulances.jpg): words read correctly on both sides. A fault in the generator had printed one side of the police car, too, in mirror writing; that is corrected.
- Motorcycle: a slim 70 cc style commuter with spoked wheels, and a faired sport bike. New in traffic: motorcycle rickshaw with two passengers and decorated truck (Cairo), cyclist with pedalling legs (the other cities).
- [Riders, cyclists and rickshaw passengers](audit/riders.jpg) are the same people as on the pavement, set down in a fixed pose, so each costs one draw call and no extra download; the cyclist's legs follow the pedals. Their hands lie on the grips without closing.
- Joints between panels no longer break up into dots at a distance.

Traffic was measured with the real outlines of the vehicles (`node scripts/check-traffic.mjs <url>`, three minutes in each city). Before, vehicles stood inside each other 1 time in New York, 3 in Cairo and 3 in London, for up to 106 seconds, because two that turned into the same road did not see each other. Now each takes its turn at a junction: 0 overlaps in all four cities, and vehicles cover the same distance as before. With the density raised far beyond the game's own (`--dense`, 30 to 35 vehicles, two minutes) there are also 0. One overlap of 0.3 seconds in Tokyo came from a path that made a loop at the end of a tight turn; such paths are smoothed now and cars turn only as fast as they drive.

The hatchback keeps 3.96 m length and 2.48 m wheelbase, because the handling depends on them; its proportions stay a little longer than a real small hatchback. Wheels keep their size for the same reason. The New York ambulance has a dark opening instead of a furnished room, and the paramedics' feet show below it for a moment while they load the stretcher.

## People scenes

Pictures: [a ride in London, driver on the right](audit/scene-ride.jpg), [a ride by rickshaw in Cairo](audit/scene-rickshaw.jpg), [police stop in New York](audit/scene-police.jpg), [ambulance in Tokyo](audit/scene-ambulance.jpg).

- **Boarding**, about five seconds: the passenger lowers the arm, walks round the car if needed, reaches for the handle, opens the door, sits down, brings the legs in and shuts it. Hands follow the handle of each vehicle by calculation, so they meet it on every car.
- **Ride**: the passenger stays seated in the moving car, leans with braking and turns, looks about, and holds the grab handle when it gets rough. The taxi has a real driver whose hands follow the wheel.
- **Drop-off**: door, legs, up, door shut, to the front window, notes from hand to hand, a wave if the ride was good, and away along the pavement. The wallet grows when the notes change hands and the result follows.
- **Accident**: the injured person lies on the back, people nearby stop and look, traffic waits, hazard lights flash. Two paramedics bring a stretcher, kneel, lift, take the patient in and leave with siren.
- **Police**: the officer, in a uniform of no real force, comes to the window, the driver gets out, the fine is written and paid from hand to hand, a receipt is given and both go back. The fine leaves the wallet at the hand-over.
- The camera always stands on the side of the passenger. `node scripts/check-scene-views.mjs <url>` tries every stop that ride offers use: 502 stops in the four cities, none with a wall, the taxi or a post in the way.
- After an accident the ambulance is shown first, then the police, one at a time.
- The camera glides to its place. A Skip button at the top right goes on, or a fresh press of Space or Enter after 1.5 seconds. "Short scenes" in Settings turns the camera off; "Easy boarding" leaves out getting in and paying, but the passenger is seen walking away.

Tested in a real browser: skipping at eight moments of boarding and drop-off, pausing at three, easy boarding, scenes switched off, skipping the police stop at nine moments, the waiting passenger being knocked down, and changing city during an accident. Every ride ended, every fare and every fine was booked exactly once. Unit tests cover the step order, skipping at each step and the way round the car.

Not perfect: feet can slide a little while getting in, fingers do not close round the notes, and clothes can cut slightly into seats.

**Reported by the owner: "at drop-off the passenger is not seen getting out".** Two causes. Any touch, also a finger going back to the brake, skipped the scene; and when the passenger's model was still loading, the scene was left out. Now only the button and the keys skip, and a person from the first download stands in for one still on the way. `node scripts/check-dropoff.mjs <url>` rides eight times: finger back on the brake, Space held, people that never load, inside view, short scenes off, easy boarding, and the button. The passenger is drawn for the whole 7.2 seconds and walks on behind the bill.

## Inside view

[Pictures](audit/cockpit.jpg): hatchback, modern taxi, SUV, van, rickshaw, night, rain, phone, a ride with a cracked windscreen, looking around, reversing, and the door of a right-hand-drive car.

A new camera, "Inside", sits at the driver's head (button, key C, or Settings, Controls; it is remembered). It has a dashboard of its own for each kind of car with moving needles, warning and indicator lamps, a route map on the car's screen, a taxi meter, wipers and drops in rain, and the driver's hands on the wheel. Dragging looks around, reversing looks back, and the head movement can be switched off (it is off when the system asks for reduced motion).

- In London and Tokyo the driver now sits on the right and the passenger door opens on the left, inside and outside, for all traffic.
- Mirrors show the real scene: one is drawn each frame on high, one every third frame on medium. On low and very low they stay plain and dark. Each drawn mirror costs up to one more pass over the scene.
- Tested: all nine player vehicles, 4:3 to 21:9 and the turned stage; four rides driven by the autopilot entirely in this view in Cairo and in London; changing between all cameras; no errors.
- Nothing is loaded before the view is first chosen; then 116 KB for the hands and one more script.
- Not done: the hands are the same for every driver, the fare on the meter is an estimate until the ride ends, and outside sound is muffled but **nobody has listened to it yet**.

## One interface for every screen size

[All 31 screens at 568x320](audit/ui-568x320.jpg).

The interface is laid out at one of two design sizes (phone 693x390, large 1180x720) and scaled as a whole, so a small phone shows the same arrangement as a large one. No game screen scrolls; settings and career use tabs, the four cities fit together, and only the garage's row of cars can be swiped. Long corner names are shortened to their first street.

`node scripts/check-layout.mjs <url>` opens 31 screens, including the ride result, purchase question, hint, toast and police messages with long texts and sums, and looks for overlapping, cut or scrolling parts, anything off the screen or over the taxi, touch targets below 44 px and text below 12 px.

| Stage | Languages | Result |
| --- | --- | --- |
| 568x320, 740x360, upright and lying; 740x360 also with a notch | en, fr, es, ar, ja | 775 screens, no problem |
| 640x360, 667x375, upright and lying | en, fr, ja | 372 screens, no problem |
| 800x360, upright, lying and with a notch | en, ar | 186 screens, no problem |
| 844x390, 915x412 (also with a notch), 568x300 | en, fr, ja | no problem |
| 1024x768 touch, 1280x720 | en, fr, es, ar, ja | 310 screens, no problem |
| 1920x1080, 2560x1080 | en, ar | 124 screens, no problem |

"Upright" is the turned stage. The game's text does not follow the phone's system font size: it scales with the screen instead, so a 130 percent setting neither breaks nor enlarges it. The information pages do follow it.

## Slow phones

[Pictures of low, very low, high and the settings](audit/quality.jpg).

**The speed of a real phone was not measured.** This machine has no graphics card, so the table shows only the work the processor does for each frame, with Chrome's processor slowdown (CDP) at 4 and 6 times. 33 ms per frame is 30 pictures a second, and the graphics chip's own time comes on top. These figures vary by about a third between runs.

| Middle value, 844x390 | Before, low | Now, low | Now, very low |
| --- | --- | --- | --- |
| Cairo, 4x slower: game + drawing | 8.2 + 12.2 ms | 3.3 + 6.3 ms | 3.5 + 5.4 ms |
| Cairo, 6x slower | 15.5 + 24.6 ms | 6.5 + 11.1 ms | 5.6 + 8.8 ms |
| New York, 4x slower | 14.9 + 17.5 ms | 5.9 + 12.2 ms | 3.3 + 5.9 ms |
| Draw calls, Cairo / New York | 204 / 233 | 197 / 229 | 135 / 136 |
| Playable after, Cairo, 4x slower | 6.9 s | 4.6 s | 4.4 s |
| Longest single block while loading | 4.9 s | 2.7 s | 1.8 s |
| Texture memory, Cairo (estimate) | 131 MB | 64 MB | below 64 MB |
| Download needed before play | 7.4 MB | 5.4 MB | 5.4 MB |

- Automatic quality is the default. It measures driving frames and lowers resolution, then shadows and effects, traffic, people and view distance within seconds; it raises them only after a long calm and waits longer after each failed attempt. A quality chosen by hand is never changed. The switching was tested with made-up frame times, not on a slow device.
- The car now moves in equal physics steps, so it drives the same at 60, 30, 20 and 10 frames a second (tested). Below 8 the game itself slows down.
- Posts, trees, cars and people far from the taxi are left out of the physics.
- The other cars and people join after play has started.
- A lost graphics context pauses the game and is restored. Changing cities four times left memory use unchanged.
- The longest block that remains is the shader compiler of this machine's software renderer; on phones shaders are prepared in the background, which could not be tested here.

## White flashes and sudden changes of brightness

**Reported by the owner: "a white shadow reflects again and again".** All earlier tests ran without shadows and effects, because the game leaves them out where it finds no graphics card. `node scripts/check-flicker.mjs <url> [city]` makes the game believe in one, drives by day and at night and compares every picture with the next. It found:

| Fault | Where | Before | Now |
| --- | --- | --- | --- |
| Each street lamp filled the picture with white haze as the taxi came near, and the haze vanished as it passed | high, at night | brightness jumped by 61 of 255 at every lamp | 3 |
| Streets not drawn at all, a white void | high on computers, inside view | brightness 221 of 255 | 57, as it should be |
| Everything more than 52 m away lit as if there were no shadows, a pale edge ahead of the car | medium and high | visible | shadows fade into the average light |
| One picture without streets in the mirrors | first moment of the inside view | yes | no |
| The few real lights jumped from lamp to lamp | medium and high, at night | yes | they fade out first |
| Streets turned pale or dark when automatic quality changed | between low and medium | by day about 30 percent, at night two to four times | about 10 percent; at night up to a quarter in single places, equal over a ride |
| Automatic quality changed back and forth for as long as one played | automatic | every 40 to 90 s | a step that failed is not tried again, and shadows appear only behind a menu |

The owner later said that on a phone, in the inside view, the whole city turns white for one or two seconds, again and again. The first fault needs "High", so it is not certain to be the one. Therefore also:

- The sky that surfaces reflect held the sun itself, 16,360 times as bright as white, and could hold a value that is no number straight overhead. Either can turn every surface white on a phone's graphics chip. The sun is left out now, the brightest value is 12, and the game looks at the finished picture and uses plain light if it is unsound.
- No surface can give out a value that is no number any more.
- Light, shadows, fog and reflections never change while somebody drives; they follow the quality in a menu or behind the bill.
- With `?debug=1` in the address small lines tell what the picture is made of, for a screenshot from the phone.

**None of this could be proven here: there is no phone and no real graphics card.** Sparks after a collision no longer cross the windscreen.

## Through the windscreen

[All nine vehicles before (left) and after (right)](audit/bonnet.jpg). From the driver's seat the road showed between dashboard and bonnet, because the outside of the car is hidden in that view. A dark closed sheet now lies there, under bonnet and wings, and there is a floor. `node scripts/check-bonnet.mjs <url>` paints the world in one colour and looks for it below the edge of the bonnet: at most 0.25 percent of the picture remains, a sliver at the far corner of a wing; before it was 6 to 13 percent in the hatchback.

The cracked windscreen showed white rings from slight damage on. Now thin jagged cracks appear from half damage on, low in the middle.

## Faults found by a second look at the whole game

| Fault | Now |
| --- | --- |
| In Cairo the car could drive onto the Nile | banks closed; no open water can be reached in any city |
| Bare ground and an invisible wall beyond the last street | a site fence, with red and white boards across the roads |
| Offers ran out and rides took longer while the game was paused | the game has a clock of its own that stops |
| Restart during the goodbye brought the bill of the old ride | everything of the old ride is cleared |
| Behind another app the game and its sound ran on | it pauses and falls silent |
| Sound off was forgotten | remembered |
| Fuel only fell and meant nothing | a warning, a limping car, and "Fill up" in the pause menu; not kept after closing the game |
| Camera inside walls when the car stood on a pavement | 0 of 240 places; under an awning in 1 |
| Broken settings locked the settings page | unknown values fall back |
| Yesterday's earnings were shown as today's | corrected |
| Install guide, credits and feedback only in English; some Tokyo streets only in Japanese | five languages; Latin letters everywhere |

`scripts/check-map.mjs` and `scripts/check-states.mjs` repeat these.

The fence and the river banks were sheets at first, and a fast car went through them; the first check looked only at the drawing. They are solid blocks now, and `scripts/check-walls.mjs` drives into them: 1,152 crashes at up to 222 km/h in four cities, none got through.

## Sharper and livelier pictures

[Before (left) and after (right)](audit/graphics.jpg) on a screen with two device pixels for each unit, as on a phone: Tokyo low, New York and Cairo lowest from the driver's seat, London at night.

- Edges are smoothed on every quality, and the light steps draw 1.5 instead of 0.7 to 1 pixels for each unit. When time is short, parts of the streets, traffic and distance go first; resolution is the last to go.
- Houses and trees cast shadows on every step. On low and lowest one picture of the shadows of the whole city is drawn once and then kept.
- [Daylight in the four cities, before and after, from behind and from inside](audit/daylight.jpg). The sun stands behind the taxi's shoulder where a game starts, shade takes warm light from the ground, asphalt is a mid grey and leaves are fresher. The street is 30 to 60 percent brighter than before, with nothing burnt out. Evening is golden.
- Low and medium differ by 1 percent in brightness on average, lowest by a few percent, single places by more.

**This costs time.** Drawn with a software renderer in New York: lowest 60 to 132 ms, low 98 to 259, medium 230 to 382; with the same number of pixels lowest 73 to 99, low 99 to 153, medium 210 to 214. On lowest the city uses plainer materials and the sky is drawn last. It is not the speed of a phone, whose chip smooths edges much more cheaply, but a weak phone will settle on a lower step than before. Automatic quality now reaches that step within five seconds in a calculated example, and starts there the next time.

## Accidents

The ambulance and the police car used to drive in a straight line and knew no houses. The ambulance often parked inside one, the police drove through them, and the camera could stand where nobody was to be seen.

Now both come along the streets from out of sight, with the siren also against a one-way street. They look for a place on the road with at least 1.5 m to any other vehicle and room behind the open doors, and the stretcher takes a free way on foot. Whoever lies in a wall or under a car is moved to the nearest free spot. The police wait until the rescue is over. The camera tries about 240 places, looks from each at head and body of everybody, and changes its place when something moves in between. Both drive off along the street. The same holds for the stop after traffic fines.

`node scripts/check-accidents.mjs <url> [cities] [number] [folder]` plays accidents in lanes, narrow streets, junctions, dead ends, on the pavement, facing a wall, crosswise and near water, and looks at every step. In the last run of 239 accidents in four cities no vehicle was in a house or in another vehicle at any moment, none stood closer than 1.5 m, and at least two thirds of the people were seen for 85 to 100 percent of each scene, 94 to 96 on average. One dead end in Tokyo had no way for an ambulance, so the injured person gets up without one. In one dead end in London the ambulance needed 45 seconds to get out again. What blocks the view is worked out from outlines of houses, vehicles, trunks and crowns, not from the drawn picture.

A scene is never shown more than 40 m from the taxi, where the street may not be drawn, and not while the taxi still rolls. If the police find no way near, their car is put on the nearest free place. Before, the officer could set out 70 m away, and the camera then showed the empty street between him and the taxi.

[audit/accidents.jpg](audit/accidents.jpg) shows twelve accidents picked by chance.

People on foot now walk round a standing taxi. Before, somebody who walked into it counted as run over. A standing car also no longer creeps when a wheel is on the kerb.

## Traffic rules

Other traffic stops at red and at amber when it cannot make it, lets oncoming cars pass before it turns across, keeps to its side and to the limit, and moves over for a siren. In three minutes in each city it came over a stop line 185 to 235 times, never at red.

The player hears a word first and then pays 15 credits: for a red light, more than 10 km/h too fast, the wrong side, a one-way street, the pavement, and people on the road. The third fine in a ride, or racing, brings the police. Nobody is blamed after a crash, at a stop, or when something stands in the way, and the first ride and the setting "Warnings only" cost nothing. A ride without a remark earns 8 percent more.

`node scripts/check-rules.mjs <url>` tests the traffic, every rule with a case that must stay silent, and a driver who keeps the rules: 8 rides, no remark without a reason.

The bonus also needs a ride without a knock. The autopilot lost it that way: 10 knocks with a passenger on board in 3 rides in Tokyo, 1 in 3 rides in London, where 2 rides earned it. How often real players earn it is not known.

The police stop after the third fine was played from start to end in all four cities, with a passenger waiting at the kerb and with one on board: 22.8 seconds, the officer's own words for this case, no ambulance, 80 credits, the driver back in the seat. It could begin while somebody was getting in, and somebody could get in during it; neither is possible now.

Cars that stood long without a red light were looked at again. In that test the player's taxi stands in the lane for three minutes, and four of the six long waits were behind it or close to it, among them the 54 seconds in New York. One car in London stood 20 seconds at a junction, and one 23 seconds in a turn 11 m from the taxi; their cause was not followed further.

Traffic also brakes for somebody at the kerb who is about to step onto the road. How often that happens was not measured.

## Loading screen

There were two before the menu, with different pictures and texts. Now there is one. It is in the first HTML, and the running game only moves its bar and changes its words. One daylight picture for everybody, the heading and the links to the information pages stay as real text, and a change of city uses the same screen. The film is in [audit/start.jpg](audit/start.jpg).

`node scripts/check-start.mjs <url> [folder] [slowdown]` records a first visit, a second visit, a visit offline and a phone held upright, and looks for a second picture, a logo that moves and a bar that goes back. It also checks that the words fit in five languages at nine sizes.

The menu now appears when its first picture has been drawn; before, up to three seconds of work came after the loading screen had gone. Measured with the processor slowed down and a software renderer, from the first request to the first moving menu: 11.3 to 9.9 seconds at 4 times slower, 14.8 to 13.9 at 6 times slower (one run each). Most of it is building the streets, 5 to 6 seconds at 4 times slower. On a slow connection (600 KB/s) a first visit takes about 16 seconds, half of it the download.

The page can still be busy for one to three seconds at a time while the streets are joined and the first picture is drawn. The bar is animated apart from that work, but whether it looks smooth on a real phone was not seen.

## Always landscape, and never led away

The guide, the privacy page and the other links used to be separate pages. Leaving the game ended full screen and the lock, so the phone stood upright and the game loaded again. Now these pages open inside the game, from the same HTML files, also while it loads and without a connection. The links stay real links. Other sites open in a new tab. The back gesture closes the page, then the menu, then pauses; on the title, in the pause menu and on the result it takes a second one to leave.

The first version of this still locked the screen to landscape with every tap. Each time the back gesture ended full screen the lock was gone, and the phone turned its whole screen again. Now the game never turns the window. In an upright window the style sheet turns the stage, and full screen, asked for only by Drive, Resume and Keep driving, only keeps the window as it is. If the phone is held the other way round, the picture follows after 0.7 seconds, but not while steering by tilt. The installed app lies on its side by its manifest.

A turned stage is now the usual case on a phone, and it showed faults that had been there before: sliders stayed where they were touched, the row of cars in the garage and long pages did not scroll, and in the driver's seat the finger moved the head only for a moment, on a lying phone too. All four are fixed. The list in the feedback form is now a row of buttons, because the browser's own list would open upright.

While somebody types on an upright phone the stage stays as it is, and the text moves to the half the keyboard leaves free.

`node scripts/check-landscape.mjs <url> [folder]` imitates six phones that behave like Chrome on Android: upright and sideways, auto-rotate on and off, full screen refused, installed. It goes through links, menus, driving, pause, result, back at each place, another app, typing and holding the phone the other way round. The game turned the window 0 times, and none of about 6,000 frames lay the wrong way. `check-steering.mjs` tests wheel, pedals and tilt on an upright phone too, 107 checks.

Limits: in a browser tab the first back gesture ends full screen, which cannot be prevented; the game takes it as "back". With auto-rotate on, the phone itself may turn the window when full screen ends while it is held sideways. The keyboard and the browser's install question open upright. A turned stage took as long per picture as a lying one in the software renderer; on a real phone this was not measured.

The wide table in `about.html` was cut off on a phone; it scrolls now. `404.html` was reported to be 980 pixels wide on a phone. Here it was not: it has its viewport line and is as wide as the phone.

## VR removed

The VR mode is gone, as the owner wished: menu entry, code, library and every mention on the pages. The built JavaScript shrank from 7.4 to 4.1 MB. Most of that was only loaded on headsets, so the start downloads just 10 KB less. The installed packages are 36 MB smaller.

## Returning players

Someone who had the old version kept its models in the browser, and the new game then stopped before it started. Files without a fingerprint in their name are now compared by content. `node scripts/check-update.mjs <old build> <new build>` plays this through: 110 stored files, none from the old build, and a save made by the old version, with money, level, 61 rides and four vehicles with paint, upgrades and damage, is unchanged. The new version takes over when all tabs of the game have been closed once.

## Pages and video

The information pages are now built from `site/`: 22 pages in place of a few short ones, with one menu, one footer, breadcrumbs, and related pages. Street names, lengths, limits, fares, prices and weights in their tables come from the game's own data when the site is built. Their sentences were checked against the code and the maps by hand, and claims that could not be backed were taken out. `features.html` and `promo.html` were merged into other pages and redirect there.

Tests look for dead links, pages without a link to them, double titles or sentences, structured data that is not on the page, and the publisher account. At 360 and 1280 pixels no page is wider than the screen and no picture is missing. Inside the game the pages open as sheets, offline too, but then without the pictures that were not looked at before.

Where WebGL 2 is missing, or the game's file does not arrive or fails, a page to read with one heading, pictures and links takes the place of the loading screen; six such cases were tried. Before, the bar stood still for ever. On an imitated phone with slow 4G and a processor four times slower the first paint of the start page came after 1.3 seconds and that of the guides after 0.5, without layout shifts (`scripts/check-speed.mjs`). That is an imitation, not a measurement on real phones.

The figures on the page about real taxi rules come from search summaries of the official pages and one newspaper, because those sites could not be opened from here.

The start page carries its introduction and 14 links as visible text on the loading screen; on low screens the second paragraph is left out.

The game itself shows no ads any more. The account's meta tag stands in the first HTML of every page when `VITE_ADSENSE_CLIENT` is set. In the EEA, the United Kingdom and Switzerland storage for ads and measuring is denied by default until somebody agrees. What the owner has to do is in [ADSENSE.md](ADSENSE.md). Google's help pages could not be opened from here; what is said about them there comes from search results.

The gameplay video is 56 seconds and 17.6 MB, from the running game. It is recorded picture by picture (`promo-video/scripts/record-clips.mjs`), so it says nothing about speed; its music is the old soundtrack. It was made again on 24 December 2026 with the new rickshaw, the busier streets, the mirrors and the rear camera; the accident and the car behind the taxi were set up for it. The site's pictures and the launch screenshots come from the same recordings.

## Loading time

The menu now comes before the city. It lies over the loading picture and can be used while the city is built behind it; who presses Drive early sees the loading screen again until the streets are there. Measured with `scripts/check-loading.mjs`, before → after:

| Connection, processor | Visit | Menu usable | Drive pressed at once: first picture | Longest block after the menu |
| --- | --- | --- | --- | --- |
| 40 Mbit/s, full speed | first | 11.3 s → **0.3 s** | 21.6 s → 10.2 s | 408 ms → 1142 ms |
| 40 Mbit/s, full speed | second | 8.0 s → **0.6 s** | 12.7 s → 8.1 s | 457 ms → 1718 ms |
| 9 Mbit/s, 4 times slower | first | 18.4 s → **0.7 s** | 30.7 s → 16.3 s | 494 ms → 1615 ms |
| 9 Mbit/s, 4 times slower | second | 14.9 s → **0.8 s** | 21.4 s → 13.5 s | 509 ms → 1422 ms |
| 3 Mbit/s, full speed | first | 14.5 s → **0.9 s** | 24.6 s → 12.8 s | 416 ms → 1373 ms |
| 3 Mbit/s, full speed | second | 7.7 s → **0.5 s** | 13.2 s → 7.2 s | 395 ms → 1187 ms |
| 9 Mbit/s, 6 times slower | first | 24.2 s → **0.8 s** | 38.6 s → 18.0 s | 486 ms → 1578 ms |
| 9 Mbit/s, 6 times slower | second | 19.9 s → **0.9 s** | 28.1 s → 15.0 s | 551 ms → 2127 ms |

There is no graphics card here: the processor draws every picture, which is most of what is left, and the longest blocks are the first pictures of the finished city. So the table compares two builds on one machine; a real phone will show other times. `?debug=1` shows the times of the device at hand.

What was in the way:

- Every shader was built up to three times: for daylight, for a 4 x 4 picture that is only there for the shadows, and for the evening of the title. Now once, and pressing Drive builds none again. For that the evening of the title has painted lamp light, unless the drive is in the dark too.
- Road, pavement and wall pictures were calculated point by point and then covered completely by photos.
- For every post and every painted line the whole city was searched. The streets are built in little more than half the time. Shapes and colliders of all four cities are the same as before, number for number.
- Long pieces of work are cut into short ones, so that the menu answers.

- The physics program was carried as text inside the code. It is a file of its own now, 1.6 MB, and the game's code went from 3.4 to 1.2 MB. The table was measured before this step.

- The car, one person and the photos of road and walls were asked for only when the game's code had arrived. They now come beside it. The files for offline play, some 15 MB, wait until the city stands.

At 9 Mbit/s and a processor four times slower the time from Drive to the first picture was 21.0 s (the build of the table above), 20.0 s with the physics apart, both the middle of three runs, and 16.4 and 18.6 s with all of this, against 20.0 s twice for the earlier build in the same round. The runs scatter by some two seconds.

Not done: preparing the city's shapes when the site is built.

## Starting over a bad connection

One failed request was enough to end the start: without the car, a person or the physics the page for browsers without 3D appeared, on a phone whose graphics were fine. It cannot be proved that this happened on the owner's phone, but it gives exactly the page seen there.

- Every file of the start is asked for again with growing pauses, at once when the connection returns, and goes on where it stopped if the server allows it. The loading screen says so, and Drive stays pressed, even if the page has to load again.
- Nobody waits for a person, the photos or the details of the streets; they come later. If the own car does not arrive within about ten seconds, another car takes its place until it does.
- The page to read appears only without 3D, or for a fault of another kind, which it then names in small letters.
- The service worker stores first what the start has used. It no longer reloads a start page that shows the old version, because Drive may just have been pressed there; the next start brings the new one.

`scripts/check-connection.mjs` starts the game in 47 ways: nine files failing once, three times, breaking off or missing for ever, no connection for 1, 5 and 20 seconds at three moments, a phone offline, slow 3G, with everything stored, upright and sideways, Drive at once and later. 46 were right at the first run; the one with a broken style sheet was repaired, and a second full run passed all 47. Where the code, the physics or the map never come, the game waits and says so.

## Damage without a crash

On the live version the car took damage in turns and on letting go of the pedal. The game called every change of speed by more than 2.4 m/s within one picture a crash, without asking whether anything was touched. On a slow phone a picture lasts up to an eighth of a second, and ordinary braking reaches that. With pictures that long, 13 of 20 reported crashes in New York had nothing beside the car.

A crash is now a real touch, asked from the physics in each of its equal steps of a sixtieth of a second. Its strength is the speed at which car and obstacle came together just before, straight into the surface. The road and kerbs do not count, nor does anything slower than about 5 km/h. Sliding along a wall is one light scratch. Other cars used to cover the way of a whole picture in a single step and hit several times too hard on slow devices; they now move in the same small steps as the taxi. Police and ambulance follow the same rule, and damage appears on the side that was hit.

- Unit tests: all nine cars at 60, 30, 12, 8 and uneven pictures a second with turns, coasting, braking, handbrake and kerbs, no damage. Wall, post, standing car, oncoming car and person at 10, 30 and 80 km/h: one crash each, strength and damage within 15 percent of those at 60.
- `scripts/check-damage.mjs`: 24 km through all four cities with all cars and picture lengths, 124 impacts, none with nothing there. The check finds the fault in the version before.
- In the running game a person is hit once, with the same damage at every length of pictures, and somebody who walks up to a standing car does no damage. 56 accidents were played again, none in a house or in another vehicle.
- The patience of the traffic rules counts seconds, whatever the length of pictures. Fuel goes by the distance, and nothing in the game counts hard braking.

Every car of an earlier save is repaired once, free, with a short notice.

## Updates

People who had an earlier version stored kept getting it, on the live site too: the first version's service worker answered every new address with the old game, and a new worker waited until all windows were closed. The earlier check opened only the start page after the last window was gone, and so did not see it.

The worker is written by hand now (`src/pwa/sw.js`). It takes over at once and installs nothing beforehand. Pages come from the network, for at most four seconds, then from the store. A window of an old version that stands on the address of a guide is loaded again. A window on the start page is loaded again only if it is the only one and has just been opened, because another could hold a ride.

`scripts/check-update.mjs` tries the first version, 5481266, ecad37e and 0cb6e36 against the new build: five addresses, one and three windows, a slow connection, the saved money, and offline afterwards. All 36 cases end well: with one window on the first visit, on the start page with three windows at the next reload. How soon depends on the old version, which asks for the update only when it has started itself; here, without a graphics card, that took 3 to 26 seconds, the new worker itself about one. A ride in the new version goes on when a newer one arrives, and the menu offers it.

If an old window already had a newer version waiting, its own code may reload it when the new worker takes over, even during a ride. That is in the old code and cannot be changed; money and cars are saved.

### Coming back after a short look

The owner's check found a visitor of the first version who stood on the loading picture. If the first look after a release ended at the wrong moment, about six seconds, the new worker came during the next visit, while the old page was still being fetched. That window was on no list, got new models for old code, and stopped. Seen here in 1 of 15 visits. The worker now writes down who is there before it takes over, knows which windows it has served itself, and starts a window anew that was caught in between: nothing can have been pressed there yet.

`node scripts/check-return.mjs <new build> <old build> …` looks in for 0.5, 1, 3, 6, 10 and 15 seconds, goes away and comes back twice. From 2d9e02c, 5481266, 0cb6e36 and d71224b, ten times each: all 240 reached the menu, and the third visit always had the new version. The 36 cases of `check-update.mjs` still end well.

## English only, December 2026

The owner decided that the game speaks English to everybody. The other four languages, the choice in the settings and the right-to-left layout are gone; what this document says about them further up is history. A language saved earlier is ignored and every other setting kept. Shop signs stay in the language of the city, each city with its own words (`src/3d/cityTextures.ts`).

`node scripts/check-english.mjs <url>` reads every text on the page from the first picture on, through all screens, the garage and two rides, with four saved languages and six browser languages in all four cities: about 10,000 texts each, no letter outside English, all street names readable. `check-layout.mjs` looks for the same.

## Rickshaw, December 2026

The first rickshaw was a round bubble that cost more than a car. It has been drawn anew from three photographs of the owner: [front, side, rear and three-quarter](audit/rickshaws.jpg).

- (Until 28 December; replaced by the rickshaw from Blender, see below.) Yellow with blue canvas, two lamps side by side, the hood folded behind the bench; or black with a yellow windscreen frame, round lamps and a closed hood with a window. The paint decides which. Both drive in Cairo's traffic too.
- 2.70 m long, 1.30 m wide, 1.75 m high, wheelbase 1.90 m, wheels 0.40 m across. Open sides, flat floor with a step, one seat in front, a rail and a bench for three behind it. No maker's name or badge.
- From the driver's seat: the painted windscreen frame, the handlebar, open sides, the canvas on its tubes.
- The motorcycle rickshaw got a yellow roof, a painted board round its edge and a fringe of tassels.
- 400 credits instead of 1,600, fare ×0.85, 60 km/h, half the usual cost of fuel and repairs. Whoever owned one gets 1,200 credits back once, with a notice.
- Drawn by hand in `scripts/cars/rickshaw.mjs`, 20,200 triangles near and 2,500 far, 179 KB. Not a scan: cloth has no folds or seams, metal no dents or dirt.
- Checked: steering by arrows, wheel and tilt, both ways up; boarding and paying in eight ways; no road shows through the cabin.

## Busy streets, December 2026

Before, the cars were spread over the whole city and most were never met. Now they stay round the player: whoever is left behind comes in again round a corner, behind him or beyond 195 m, and nobody comes or goes in the picture (`src/sim/nearby.ts`).

`node scripts/check-density.mjs <url> [minutes] [qualities]` drives through each city and counts. Quality low, two minutes each:

| Within 120 m / of these in sight ahead | Before | Now |
| --- | --- | --- |
| New York | 2.0 / 0.5 | 13.7 / 4.7 |
| London | 1.9 / 0.7 | 9.4 / 1.7 |
| Tokyo | 1.6 / 0.2 | 14.1 / 3.1 |
| Cairo | 2.0 / 0.4 | 16.4 / 5.4 |

The aim was 4 to 7 in sight. London and Tokyo stay below it on average: their streets are short and bent, and more cars there only made queues. In none of the runs did a car or a person come or go in the picture. The lowest quality has a tenth fewer cars and about half the people.

- Each city has its own mix: rickshaws, motorcycles, white minibuses and faded saloons in Cairo; yellow cabs and vans in New York; black cabs and red double-deckers in London, of no real make; small cars, dark taxis and scooters in Tokyo.
- Settings: Traffic low, normal, busy (×0.6, ×1, ×1.4). Automatic quality takes away a third of cars and people before the picture loses sharpness.
- Distant cars share three draw calls (`src/3d/farFleet.ts`); only cars within 36 m and people within 24 m take part in the physics.
- New rules: nobody steps in front of a car that is about to go; junctions that hang together are crossed one after the other; nobody drives into a junction without room behind it; only the first of a queue has a claim to go; the whole body of a long vehicle counts when it turns; near an accident the streets are kept emptier so that help gets through.
- Cost of a frame on the lowest quality, script time on this computer and no measure of a phone: about +7 to +13 %, with 6 to 13 % more draw calls, measured shortly before the last changes to the junction rules. FPS was not measured. While an ambulance or the police are at work it is more.
- With 1.6 times the traffic, more than the game offers, an overlap of a few decimetres still happens now and then.
- No parked cars: the kerb is needed for stopping, for giving way to an ambulance and for the start.

## Bonnet without gaps

With a damaged front the bonnet was lifted by up to 28 cm and the street showed under it, most of all in the bonnet camera. It now stays on the car: a fold, small waves and an edge that is a few centimetres up. Below it is a dark engine room with walls, and behind the bumper a dark copy of it. The front is pushed back as one piece. The van's bonnet camera sat inside the cabin and is now in front of the windscreen.

`node scripts/check-holes.mjs <url>` paints the world in a marker colour and looks at all nine vehicles with a front damage of 0, 30, 60 and 100 %, from the bonnet camera, ahead, the side and above: no hole in 144 pictures. It counts holes of more than 60 to 90 pixels in a picture of 640 by 320; the old model failed it.

## Mirrors and rear camera

On weak phones the mirrors were only dark glass, and the inside one hung behind the card of the ride. Now every quality step draws them.

- The inside mirror shows the road behind, the rear window and the passenger's face; it is aimed at the seat in each vehicle. It hangs right of the card, the driver's own outside mirror between the card and the buttons. The other outside mirror can lie behind the buttons on a phone.
- On the two lowest steps: 224 by 64 and 120 by 80 pixels, one mirror at a time, about ten pictures a second, only what is within about 70 m, without trees and without people beyond 25 m.
- Reversing brings a tablet out of the dashboard with a live picture from the tail, not mirrored, lines on the ground that bend with the steering, bars in green, yellow and red, the distance, and a beep that quickens. It looks for cars, houses, posts, trees and people along the way the car is steered. The map comes back on going forward. The head no longer turns round by itself; dragging still looks round.
- The rickshaw has round mirrors and the tablet over its handlebar.
- Cost in the driver's view, on this computer and no measure of a phone, at 30 pictures a second: low +11 % draw calls, +8 % triangles, +21 % script time (4.1 to 5.0 ms); lowest +10 to 12 % draw calls, +4 to 6 % triangles, script between -1 and +21 %. The aim of 10 and 12 % is met for the drawing, not for the script. FPS was not measured.

`node scripts/check-mirrors.mjs <url>` sits in all nine vehicles, in Tokyo on low and New York on lowest, at 640 by 360, 800 by 360, 915 by 412 and 1024 by 768: the inside mirror is free and shows the passenger in all 72 cases, the driver's own mirror is free but for up to 12 % at its edge, and the rear camera comes and goes in all nine. [Going forward and reversing](audit/mirrors.jpg).


### Afterwards: closer traffic, help that always comes, windows of an older release

- Vehicles within 60 m ahead and in sight, two minutes of driving on low: New York 2.7, London 1.4, Tokyo 1.8, Cairo 1.8. Share of the time with none that close: 3, 35, 16 and 29 %. It depends on the streets of the ride; a shorter ride in London gave 1 %.
- After the start all vehicles are shown after 1.1 s instead of 10.5 s (Cairo, this computer): until its model is built, each car is drawn as it looks from afar.
- Time per step, low, 95th percentile, against the state before the mirrors: London 2.4 to 2.9 ms, Tokyo 2.4 to 2.2, Cairo 1.9 to 1.9. Measured on this computer, not on a phone.
- In full streets an ambulance could be called off after 70 s, and somebody who was hurt got up after 50 s. Both are over. If no street leads there, the ambulance is set down near by, if possible out of sight.
- From the driver's seat, notices stand below the inside mirror.
- The rear camera stays for three seconds after the last movement backwards, and as long as the pedal is held against something; the accelerator ends it. The case of being held against something was made up in the check by stopping the physics.
- A window that was open during a release cannot load the parts of its code it needs later. It finishes the ride and is loaded again in the menu. Tried with two builds and a small server, not on the real host.

## Phones that refuse memory

On 24 December 2026 the game did not start on the owner's Android phone. What that phone says is not known yet. Found by imitation: one single refusal of the graphics context or of the physics engine's memory ended the start.

- One canvas for everything, opened in `index.html` before other memory is taken; before, two trial contexts and the game's own were opened one after the other. If it is refused it is asked for again without smooth edges, then after 0.5, 1.5, 4 and 6 seconds (`src/start/graphics.ts`).
- Every WebAssembly program, the physics engine's and that of the reader of the models, is asked for again after 0.5, 1.5 and 4 seconds (`src/start/memory.ts`). If the reader stays refused there is no other way to read the models. The physics engine asks for 18 pages, about 1.1 MB, at first; there is nothing to make smaller there.
- Graphics lost between the page and the first use by three.js get 2 seconds to come back, then another canvas is asked for, without loading the page.
- Any other failure, and graphics that stay away for 5 seconds, load the page again as a light start (`src/start/light.ts`): plainest picture, pixel ratio 1, no smooth edges, no mirrors, fewer cars and people, other cars as they look from afar. It rises to "low" by itself. It stays for the device until two starts have gone well, after a second failure for twenty.
- If the phone closes the page during the start or the first half minute, the next start is light. A second tab opened in that time counts as that by mistake.
- Phones with 4 GB or less and older chips begin on "lowest".
- The page with the reason has a code, chip, memory, system and browser at the top. The same goes to Tag Manager as `game_started` or `game_start_failed`; the container needs a trigger for these before Analytics shows them.

Memory in MB, New York after ten seconds of driving, imitated phone of 800x360 with ratio 2.625 (`scripts/measure-memory.mjs`):

| Build | low: graphics | low: all | lowest: graphics | lowest: all |
|---|---|---|---|---|
| 5481266, first release | 145 | 227 | 110 | 208 |
| d71224b | 145 | 221 | 106 | 196 |
| 7dc1fbb, mirrors | 157 | 241 | 121 | 219 |
| a8b132e, before this work | 158 | 247 | 121 | 229 |
| now | 92 | 173 | 49 | 157 |
| now, light start | | | 37 | 112 |

"Graphics" are pictures, shadow map, reflections, shapes and the canvas, reckoned with four samples; "all" adds the physics engine and JavaScript. It is counted from what the game asks WebGL for; no real driver was measured. Graphics are at 58 and 41 percent, everything together only at 70 and 69: JavaScript still holds 70 to 100 MB, for the most part the shapes of the vehicles, which are needed again when a phone takes the graphics away and gives them back.

What gave way: the standing shadows keep no colour and half the depth, and on lowest a quarter of the area, so that tree shadows are fainter there; reflections in half the size; the largest pictures halved on low, all of them on lowest; lowest is drawn with at most 1.25 times the points of the stage in place of 1.5.

`scripts/check-start-hard.mjs` imitates 41 cases. It drives in all but those that refuse for ever. The refusals are made up in the browser; no real phone was tried.

## Damaged files in the browser

On the owner's phone the game started in an incognito window but not in the normal one, so something stored for the site was at fault. A stored file that is damaged was answered from the store for ever, and as unchanged files keep their name, no release repaired it. That this was the case on that phone is likely, not proven.

- The worker knows size and SHA-256 of every file. It stores only whole ones, looks at the size before the first use, and at the hash of everything that earlier workers stored once for each version.
- Whatever makes the start fail, `sawariRepair` in `index.html` throws the stored files away, asks for them again past the browser's own store, and starts once more; the second time without the worker and under a new address. Only then comes the page with the reason. The save and the settings are not touched. Without a connection nothing is thrown away. "Try again" does the full repair.
- A file that cannot be read has the code FILE-1 and its name.

`scripts/check-damaged.mjs`: nine files of the start, each cut in half, emptied, replaced by a page, with a wrong type, and scrambled in the same length, stored by five builds; and half a file from the network.

## People are solid

Seen from above, four minutes of walkers in New York, before and after: [people-solid.jpg](audit/people-solid.jpg). Blue is street furniture, green trees and posts.

- The outline of every bench, stall, shelter and box on the pavement is known now, to people and to the taxi; before, each was a thin post.
- A pavement line is bent round everything on it before anybody walks there, and it stays off the road. Where nothing gets past, people turn round. They cross at junctions only, after a look, and faster.
- They pass each other on the right, stop behind somebody, walk round a car that stands in the way, and jump aside when one comes at them.
- A hit needs a touch: the outline of the car with round corners and a body of 40 cm, and more than 5 km/h. Below that they step back and complain.
- The passenger, the officer and the driver look for a way round the car and what stands beside it. The stop is chosen where the length of a car is free; if a tree is at the door, the game says so.
- If the waiting passenger is hit, or sees somebody hit within 45 m, the ride is off, and there is no new offer until help has been.

`scripts/check-people.mjs` looks at everybody thirty times a second: three minutes of driving and 40 rides in each city.

## Accidents and crashes

After a recording by the owner: the taxi stood at once when it hit a scooter that did not move, a post cost "a few yellow dots", a second injured person got no ambulance, and the police followed for 100 seconds without a stop.

- What the taxi hits gives way by its weight (`src/sim/knock.ts`). A car slides and turns, waits with its lights blinking and drives on; a two-wheeler falls over and its rider lies on the road and is helped like a walker. Bins, cones, boards, barriers, bollards and crates are knocked over; benches, stalls, trees and lamp posts are not, and none of them bends.
- A hard crash takes the tyres' hold for a moment, so that the car turns off what it hit. The body dives and leans, glass and dust fly, and there is a sound of glass. **Nobody has listened to it.** Dents are still those of the damage steps, not at the exact place.
- Everybody who is hurt is taken, one after the other, by the same ambulance, also when the taxi drives on.
- A police car on patrol within 75 m takes over the case. Whoever slows down below 15 km/h with the police within 22 m is stopped. There is one police car; after half a minute without success it comes from another side. It does not box anybody in.
- Emergency vehicles plan 5 m of room round the taxi (less in streets where that leaves no way) and never push a taxi that stands.

`scripts/check-crashes.mjs` measures all of this in every city.

## Cameras

- Near a wall the camera behind the taxi came down to the roof. It now keeps at least 4.2 m from the middle of the car: it slides round the car along the wall, prefers places from which all four corners are seen, and goes above it only where nothing else is left (`src/sim/scenes/chase.ts`). Buses and lorries count as walls.
- Trunks, posts and signs between the lens and the taxi were dotted away for a day. The owner did not want see-through trunks; nothing solid is faded any more.
- The scene at the kerb takes its first place without a wall, stall, post, tree or vehicle in the line to the faces, and otherwise looks all round. If something drives in between for half a second, it cuts to another place, at most three times.

`scripts/check-camera.mjs`: 100 stops and about 500 places at walls in each city. A house at the edge of the picture can still cover a part of the car.

## The car on the ground, its outline and its steering

- Every wheel stands on its own ground and the body leans with them (`src/3d/vehicles/stance.ts`); before, one wheel could hang in the air at a kerb. It is only for show: the physics still carry a level box.
- The checker band and the pictures on doors were part of the body; with the driver's door open the band stayed in the air across the opening. Each piece now belongs to its door.
- What touches walls was 8 % narrower and 6 % shorter than the car that is seen, and up to 34 cm too narrow for lorries. Now it follows the drawn outline to 2 cm for the nine taxis and 9 cm in traffic, mirrors included (`src/physics/outline.ts`).
- Keys and arrow buttons: a tap is a small correction, holding builds up, the lock gets smaller with speed, letting go returns to the middle within a moment, and hands off the car follows its lane gently. Between junctions a held key first moves the car about eight degrees off the road and turns it further only when held on. Tilt and the wheel are as before.
- Measured with a driver who sees everything 0.35 s late and knows only left and right, without traffic: kerbs touched per kilometre 14 before, 5 now (average of four cities); knocks per kilometre 11 before, 2 now. **No person has tried it.**

`scripts/check-car.mjs` and `scripts/check-handling.mjs`.

## Officer and driver

The officer sits in the police car, opens his door, gets out, shuts it, walks to the window, bends down to the driver and looks at him, and gets back in at the end. Jaw and head move while somebody speaks; there is no lip shape for each sound. Money and receipt are held between the fingers, and the hands meet at the fingertips. Between the steps there are short pauses. The fingers themselves do not close. The camera stands beside the two, not behind one of them.

## Rules and messages

- Red lights often cost nothing for two reasons: every bump, even one at a kerb, wiped the memory of the stop line for four seconds, and a standing car within 24 m excused everything, which is just what stands at a red light. Neither excuses a red light any more. In a ride the first offence brings "Next time you pay a fine", each later red light the fine with its sum. In the first ride of all red lights cost money in the same way, everything else stays a word; "Warnings only" costs nothing. A siren excuses only within 40 m behind the taxi.
- Messages take turns in one place, the most important first: people and money, then advice, then the rest. The hint of the first ride makes room for them.
- "Stop inside the green circle" appears within 60 m of the first passenger and goes after six seconds.
- The bill shows the sum of each finished mission and counts it in the total.

## A trial of another light

`?look=next` in the address shows a trial: lower sun, haze, clouds, worn ground, dirt on houses, darker trees, glints on wet streets, less colour. Without it nothing of this is active. It downloads nothing.

## The rescue

The owner: "putting the injured person into the ambulance has no proper feel, they go through the ambulance". It was so: the stretcher rolled over the patient, both paramedics were the same person in the same place, the patient floated up, and both stood inside the closed body while the doors shut through them. It is written anew (`src/sim/scenes/rescue.ts`, `src/3d/stretcher.ts`):

- Two different people. She rides beside the empty bed, opens the rear doors from inside and steps down; he comes round from the cab. The stretcher slides out on rails and its legs unfold.
- It turns behind the doors at the pace of two people, runs alongside the patient and stops 60 cm away. She kneels at the head, he at the hips, on the free side. Care, hands under shoulders, back, hips and knees, one lift, three steps, down on the lowered bed, blanket and straps, bed up.
- Back head first, in on the rails while the legs fold at the bumper. She climbs in and sits down on the bench; he shuts one door after the other by its edge, walks round to the cab, gets in and drives.
- Both ambulances have a room behind the cab: floor, rails, bench, cupboards, monitor, light. The square one was a solid block before.
- Each part has its own place for the camera, 4 to 7 m away: behind the open doors for getting out and for loading, beside the stretcher for care, lift, blanket and straps. Walks that show nothing new are cut, so it takes 31 to 36 seconds; without the scene camera 42 to 60. The police begin when both doors are shut. Pedals and map make room meanwhile; a touch or a key brings back the road.

`scripts/check-rescue.mjs` holds hands, feet, knees, hips, chest and head of both against walls, bed, patient and each other thirty times a second. In narrow places a hand or sleeve still brushes something for a tenth of a second. The patient lies stiffly, fingers do not close, and nobody carries the bag into the ambulance by hand.

## Portal build

`npm run build:portal` makes a ZIP for sites such as itch.io: 9.5 MB, 93 files, relative paths, without service worker, ads and install button. Since 24 December 2026 it carries the site's Tag Manager container, with the same consent default, `platform: 'itch.io'` in the data layer, a title of its own, and links to the site with utm parameters. `scripts/check-portal.mjs` drives it in a frame on another origin and below a folder, with and without storage and full screen, plays a ride to the bill with Tag Manager answering, with storage refused, and with Tag Manager blocked, and opens it without 3D. The answer to Tag Manager comes from the check itself. In a frame on another site the browser refused Analytics' cookie, and without it nothing was counted; the portal page now asks for `SameSite=None;Secure;Partitioned`, and the check compares a cookie with and without these flags. Whether visits arrive in Analytics from a real portal was not seen. This showed that a browser that forbids storage got the old generated streets in place of the real map; repaired for the site too. It was not tried on a real portal.

## Last full run

On the build of 23 December 2026 with the early menu: 107 unit tests and 25 browser checks, three at a time: an old save after the update, all states, the map, scenes, dense traffic, traffic rules and a lawful driver in four cities, crashes into the city's edge, update, drop-off, skipping, installability, rides through the menus, 1,152 screens for the layout, the bonnet view, pictures without flashes in New York, London and Cairo, steering 107 of 107, six imitated phones without a turned window, and the start.

One check of the phones failed in this run, because the test did not wait for the full screen that a busy machine gives late. The test was corrected and then passed beside two other checks. The accident scenes were not played in this run. Their code has not changed since 119 accidents in four cities were played: none in a house or in another vehicle; in three the police car had to be put in its place because it found no way, and in two no ambulance could come.

## Failed or incomplete

- **Better, but not photorealistic.** Vehicles, people and houses are the game's own simple models.
- From the air on high quality the target of 500 draw calls has not been measured again since the streets got depth. From the driver's height every measured view is under it (at most 395).
- Low quality stays near its target of 250 calls: 254 in New York and 271 in Cairo at the start.
- 41 turns in the four cities are still tight for traffic: cars take them slowly and with a visible swing.
- The simple autopilot finishes four rides in every city but does not drive cleanly: it had to reverse or use "Back onto the road" 29 times in New York, 14 in London, 25 in Tokyo and 3 in Cairo, and hit something 40, 12, 30 and 5 times, in New York mostly the new fence after leaving the road at one corner. Tight lanes may be hard for players too.
- No parked cars, no lowered kerbs, no landmarks modelled by hand. The world is flat and tunnels are left out.
- The sky is generated, not photographed; textures are WebP, not KTX2.
- Vehicle descriptions, street and city names and police lines are English in every language. The other translations were not read by a native speaker.
- Tailwind is still among the build tools although the game no longer needs it.

## Not checked

- **Frame rate on any device, real graphics cards, real phones and tablets, Safari and Firefox.**
- Tilt in the hand, the lock to landscape, the back gesture and the notch on real phones.
- **All sounds.** Nobody has listened to them.
- A real Vercel deployment, and Chrome's own install banner.
- Sending feedback to Firebase and what Tag Manager loads: both were blocked in tests so no test data reached the owner.

## What still looks unreal

- Car bodies in close-up: panels without seals, badges or fine edges, and broad smooth surfaces. Lorries and buses are the plainest.
- People: hands do not close, faces do not move, clothes are stiff, and there are nine different people besides officers and paramedics. Feet can slide a little.
- The highest floors have painted walls, and parts of houses repeat within a street.
- Leaves at the edge of tree crowns stick out as flat pieces.
- The square around Shibuya station is an empty paved area.
- Many building heights are estimates: about half in Tokyo, a quarter in London, nearly all in Cairo.
- The fence at the end of the map runs in right angles.
- Speed limits come from the map data and are rounded to whole signs.
- On low quality cars and people have only a soft spot below them instead of a shadow, and at night the light of the lamps is spread evenly.

## The camera gives way (December 2026)

- Nothing solid is ever see-through. Instead the chase camera looks one second ahead and moves aside, at most 1.5 m and at most 2.4 m a second, when a trunk or a post is about to stand between it and the taxi.
- Checked with `scripts/check-camera.mjs`: 100 trunks and posts of every city set right between camera and taxi, 0 of 400 stay there; on a bend past them at 30 km/h one stands in the line in 0.4 to 0.8 % of the pictures.
- After the taxi is set down somewhere else the camera stands behind it at once instead of flying there.

## The new light in all four cities (December 2026)

- Agreed after two trials and now the normal picture; `?look=old` shows the one before for comparing. Pictures of the same places before and after: `docs/audit/light-{high,low}.jpg`.
- New York and Tokyo: clear air. London: softer, paler sun and more haze. Cairo: warmer sun and sandy haze.
- Dusk: the sun stands at the end of the starting street. A street that runs across it lies in the shade of its houses; there the light from above turns warm, so that it is dusk as well.
- Weak devices: their coarse shadows let part of the sun through, and the wear of the ground is reckoned in a simpler way.
- Measured side by side with 831e6bc in New York: memory low 171 against 175 MB, lowest 154 against 156 MB (one run each); draw calls within 7 of about 170 to 550, triangles the same, time of a step the same. Nothing is downloaded for it but code. What the graphics chip needs for the ground was not measured, nor was FPS.
- Night in dry streets is hardly changed. Lit shop fronts do not colour the wet road yet, only upright signs do.

## Round through every city with every vehicle (December 2026)

`scripts/film-round.mjs`: 4 cities, 9 vehicles (the rickshaw in Cairo only), each by day, from the driver's seat, at a pick-up, at the payment, at night in the rain: 165 pictures, sheets in `docs/audit/round-*.jpg`, taken before the repairs named here.

Repaired after it:
- Sports coupe: the edge of the roof hid the inside mirror in every city. It hangs lower now.
- The same three or four first names came again and again. Now at least ten different ones in 24 rides.
- Leaves of a crown before the taxi in the high view: the camera goes under them, 0 of 374 places covered (London has 74 such places, the others 100).

Found and left as it is:
- One of 502 stops (Tokyo, a drop-off under the viaduct) has a pillar at the door; the game asks the driver to move on a little.
- A passing motorcycle or a board on the pavement can stand before the lens for a moment while the passenger pays (Tokyo).
- By night some Cairo side streets have few lamps, and the taxi is dark there.
- The roof of the sports coupe takes about a quarter of the height of a small screen from the driver's seat.

## What shone and what was hollow (December 2026)

- Cabin: the strip across the dashboard, handles and vents were light metal and looked like a lamp, by night as well. They are dark and satin now, metal is dull, the bonnet no longer throws the sun into the eyes. `scripts/check-cabin.mjs` measures the brightest places in nine vehicles, at three times of day, on two quality steps, standing and at 80 km/h; its limits are 150, 140 and 80 of 255, for the open rickshaw 35 more.
- Headlights: placed for the picture that is drawn (they were one frame late and shone into the cabin), dipped, and weaker close behind another vehicle. The white patch on the back of a bus at 25 to 34 m was the gloss of its paint: buses, vans and lorries have plain paint now, and no pixel of the New York bus is white at 6, 14, 25 or 34 m.
- Wheels were open towards the car; one saw the road through the far wheel under the bumper. They are closed now in all cars, lorries and buses. Two-wheelers keep their files.
- The dark patch under a car was hardly to be seen on weak devices. It is stronger, keeps the outline of the car, and lies over the road markings.

## Shop windows (December 2026)

- Every shop shows its own goods right behind the pane: tables with cups, medicine, sausages and fruit, books, flowers, bread and cakes, glasses, jackets, bowls, juice, rolls of cloth. `src/3d/shopGoods.ts` draws them in the browser; no photographs, no outside files, no brands. Beyond the modelled streets the painted fronts show the same goods, on all quality steps.
- They are flat pictures behind the glass, eight for each city, so the same bakery comes again and again. Doors of houses show no goods.
- By night in rain, shop fronts and boards throw their colour on the road.
- White boards no longer drown their letters in light.


## Street life (December 2026)

- Cars parked at the kerb, solid, only in one-way streets of at least 9.4 m, beside a pavement and well away from junctions. In London and Cairo they also stand half on the pavement of one-way streets from 6.4 m, leaning, clear of lamps and trees. Places on the low step: New York 171, Cairo 126, Tokyo 57, London 37; most wide roads of London are halves of avenues or have traffic both ways, and there nothing is parked.
- People sit on benches and at small tables, and stand talking in pairs. They get up or jump aside when a car comes. One tells with the hands while the other listens and nods, in turns; the clip is made from the standing one when the game starts, nothing is loaded for it. They do not move their lips.
- Cartons in front of shops, cables over the streets of Cairo (Tokyo had them), and on the plain far walls air units, flower boxes, washing and half-drawn blinds. The far ones are painted on, not modelled; the painted windows and ledges have shadows that make the wall look thick.
- The same shop no longer comes twice next to each other.
- The plainest quality step shows no benches, so nobody sits there.
- Accidents: an ambulance could start inside another car, and could be moved while the player looked. Both faults were older than this work. The first is repaired; the second now waits until nobody looks, and only after 48 seconds happens anyway. A police car that is set down nearer now moves together with the cut of the picture, and nobody waits for the police longer than about half a minute because an ambulance cannot get out of a dead end.
- Pictures: `docs/audit/street-life.jpg` (upper two rows high, lower two low).
- Same places before (upper row of each city, 831e6bc) and after: `docs/audit/street-high.jpg`, `docs/audit/street-low.jpg`.
- Against 831e6bc in New York, three runs each, mean: memory low 177.8 against 177.7 MB, lowest 161.6 against 162.6 MB. Draw calls and triangles on low and lowest differ by 2 at most and by under 3 %; on high up to 14 more calls and 27,000 more triangles at the starting place. Code to load: about 10 kB more, compressed. FPS was not measured.
- The road of Cairo is asphalt grey under the dust instead of brown. City cards, loading picture, shared picture and the screenshots of the install dialogue show the new light.
- Goods outside the shops of Cairo stand apart, on the ground, with the way to the door free.
- Left as it was: in 120 minutes of traffic with different starts 5 pairs of vehicles touched, in the version before 4, mostly the corner of a lorry in a turn for a fraction of a second; once two taxis stood in each other for 22 s, in both versions alike.

## Smooth, whole and seen (December 2026)

The owner tried the live game (5561a5b) on many phones: it hangs, things vanish, scenes of police and ambulance are not seen, cars are half missing. What was found, and what is measured now. All of it was measured in a browser without a graphics chip; **no real phone was used and FPS was not measured.**

- Even motion. The camera was eased towards the taxi in a way that depended on the length of each picture, so the taxi trembled before it. With uneven pictures (40 to 85 ms) speed seen from picture to picture changed by 35 percent on the live game; now by 0.1 percent, and the distance from camera to taxi by at most 0.4 cm. Cars and people too. `scripts/check-smooth.mjs`, five patterns.
- Cost of a picture on low, starting place of New York: 285 to 87 draw calls, 212,000 to 133,000 triangles (Cairo 239,000 to 125,000). The wish was 120,000. One step of the game with the processor slowed six times: 18.8 to 11.6 ms in Cairo; the physics holds 345 bodies near the taxi instead of 3,860.
- Nothing appears or vanishes nearer than 80 m. `scripts/check-pops.mjs` drives five minutes through each city and compares every two pictures. Once in a while (once in twenty minutes) somebody on foot still moves by more than two metres at once.
- Accidents, told in 18.5 seconds with hard cuts, at 33, 50 and 100 ms a picture alike: first aid, the lift, blanket and straps; both rear doors opened by hand and shut again; the ambulance drives off; the officer at the window. 25 places in each city: `scripts/check-accidents.mjs`. Hands reach what they hold within 1 to 10 cm; on the patient within 3 to 8 cm, while they lay them down for a moment 15.
- If the helpers are not loaded yet, the hurt person, the words and the fine are shown for five seconds. Before, there was nothing.
- Nothing of a scene stays behind; Skip ends it within one picture.
- Every car has an inner side now: walls, pillars, sill, floor, door linings with handle and armrest, a bench with belts, glass that is seen from inside. The live game drew these surfaces from outside only, so that one looked through an open door out through the other side. `scripts/check-panels.mjs` looks from 48 places, doors shut and open. Two-wheelers and the bus still show the back of a mudguard or window frame in 3 to 4 percent of their picture from the worst place.
- The passenger opens the door with a hand on the handle, walks round its edge, sits down, lifts the legs over the sill and pulls the door shut. The door moves only while the hand is on it. `scripts/check-limbs.mjs` holds eleven parts of the body against door and body thirty times a second; what is left are single pictures with an arm 2 to 4 cm in a door. In the coupe the guest sits in front, and its doors have no window frame.
- Legs of driver and passenger stand on the cabin floor and no longer hang under the car.
- The front side windows go down. The fare goes from hand to hand, then a small wave; the fine likewise. For this the picture cuts to a place over the bonnet, from which both faces are seen.
- Rims are grey metal; they mirrored the blue sky.
- The word POLICE stands whole on the front door.
- Rain. Two blades sweep together, worked out for each windscreen (`scripts/cars/wipers.mjs`): 87 to 92 percent of the glass, 99 to 100 before the driver, the upright blade of the rickshaw all of it; the black edge of the glass is left out. Drops vanish where the rubber has passed and nowhere else. Most people open an umbrella within 3.5 seconds, some put on a cape, a few run; benches empty; police and paramedics wear capes. Umbrellas of two people who pass may touch: in 1 of 100 looks. Streaks, splashes and spray are worked out by the graphics chip.

## The sharper sample, `?look=hd` (27 December 2026)

A sample for one block of New York, not the game's look. Pictures now and sample, at the size of a phone's screen: `docs/hd-sample/`.

- More pixels: low draws 1899x877 instead of 1266x585 of a phone's 2532x1170, high 2110x975 instead of 1688x780. Neither draws all of them.
- Light and reflection come from photographed skies. The hatchback has rolled panel edges, narrow joints, a shoulder line, tail lamps behind red glass and new mirrors. People are changed Rocketbox figures with faces blended from two. Leaves are photographed.
- Low, imitated phone: 93 to 100 draw calls (before 87 to 117), 112,000 to 194,000 triangles (before 103,000 to 184,000), memory as counted by `scripts/measure-memory.mjs` 231 MB against 200 MB. The canvas alone takes 36 MB more: that is the price of the pixels.
- Speed was not measured on any device. The sample draws 2.25 times as many pixels on low.
- Not done: only the hatchback is new, the other vehicles, houses, kerbs, street furniture and flowers are the old ones; hands and sleeves seen from the driver's seat are still those of the old figure; no sharpening filter; the sample was looked at in New York only.

## The accident told in full (27 December 2026)

- About 30 seconds, Skip at any time: the ambulance drives in and stops, both get out of the cab, the rear doors swing outwards (they swung inwards before), the stretcher comes out, both kneel, put their arms under the hurt person, rise together, carry them over, lay them down, blanket, straps, into the ambulance, doors, away. Then the police car comes to a stop, the officer gets out and walks to the window.
- The cap is measured to the head that wears it. The van's two front doors open now.
- `scripts/check-bodies.mjs` holds limbs as capsules against each other in every picture. It still reports faults: arms that carry are up to 7 cm in the body or up to 11 cm away from it for moments while the two rise, because arms and bodies do not give way as real ones do. Torso, head and legs of the two are at most 1 cm in the hurt person and nowhere in the bed (sample look, New York and London).

## Smoothness, 27 December 2026

Processor time of one picture while driving, `scripts/check-load.mjs <url> <city> 25 1 low` (computer at full speed, 160x74
pixels, software drawing). Milliseconds as median / 95 % / 99 % / worst. Not measured on a phone; frames a second
were not measured. Six times these numbers stand for a phone six times slower.

| City | before (6e6e8d3) | after (84711bd) | draw calls |
| --- | --- | --- | --- |
| New York | 5.6 / 7.4 / 8.7 / 25.4 | 5.1 / 6.7 / 8.1 / 29.3 | 133 -> 99 |
| London | 5.2 / 7.0 / 9.2 / 21.4 | 4.8 / 6.5 / 9.0 / 25.5 | 120 -> 84 |
| Tokyo | 5.8 / 8.0 / 10.4 / 59.6 | 5.4 / 7.2 / 9.0 / 31.7 | 143 -> 105 |
| Cairo | 5.0 / 6.7 / 8.1 / 21.7 | 4.8 / 6.7 / 8.2 / 28.0 | 118 -> 86 |

- The worst picture after the change is always one of the first three after the start; later ones stay at about 12 ms.
- Times six the medians are 11 to 13 ms for the simulation (wanted: 12) and 17 to 19 ms for drawing (wanted: 18).
- Not reached: 60 draw calls and 60 000 triangles on the lowest step. It has about 82 to 100 calls and 160 000 to 190 000 triangles.
- Not run: the five minutes of driving in each city.
- `check-accidents` in Tokyo, HD: 2 of 20 accidents have one camera cut of 1.6 m. `check-bodies` still fails: arms up to 7.5 cm deep.

### Checked again at the same places, with everything built (`scripts/check-budget.mjs`)

The table above compared drives in which the older build had not yet built its cars and people, and differences of a few percent are
within chance. Compared fairly, 84711bd was not faster than 16e093a: 19.4 against 18.7 ms for drawing, and 9 % more triangles.
The same drive through New York, processor six times slower, medians of single runs, before (16e093a) and after this change:

| Step | runs | drawing ms | simulation ms | draw calls | thousand triangles |
| --- | --- | --- | --- | --- | --- |
| lowest, HD | 3 + 3 | 16.9, 18.4, 19.9 -> 13.7, 14.0, 16.0 | 13.5, 14.2, 15.1 -> 12.2, 13.0, 14.0 | 121 -> 58 | 150 -> 151 |
| low, HD | 2 + 2 | 18.7, 17.8 -> 17.6, 16.9 | 14.0, 14.6 -> 13.9, 14.5 | 112 -> 65 | 177 -> 189 |

With fewer people from the start the lowest step has 133 000 triangles (one run). Only New York by day from behind the car was measured.
Still open: 60 000 triangles; the view from the seat; `check-smooth` finds people 3.3 % uneven in one of ten patterns (limit 3);
`check-pops` in Tokyo sees one person jump at 46 m (two in the older build); `check-windows` fails for the police part in both builds,
since the check is older than the scene; `check-accidents` in London, HD: 2 of 20 with a camera cut.

### First numbers from a real phone (PowerVR Rogue GE8100, ac9ea98, Tokyo, standing)

232 ms a picture: game 130, drawing commands 34, the rest (68) not explained. The game took up to five steps of the whole world for one
slow picture, so slow pictures made slower ones. Since 55ed1d3 it is one step. `scripts/check-step.mjs`, lowest step, Tokyo, median
milliseconds of the game on this computer for a picture of 33 / 66 / 100 / 232 ms: before 1.2 / 1.9 / 2.0 / 4.2, after 0.7 / 0.8 / 0.9 / 1.4.
How fast it now is on that phone has not been measured.

Weak devices no longer draw pieces of the city that no place nearby can see (`scripts/build-insight.mjs`). Compared with the whole city in
1428 pictures of four cities, one had more than six pixels missing: 18, a hazy roof line far off in Tokyo.

### Turning, and draw calls on the plainest step, 28 December 2026

- Turning with the gas held (`scripts/check-corners.mjs`, four cities, 30, 40, 60 km/h, 33 and 130 ms a picture): keys 704 of 720, wheel
  702 of 720. Before: 4 of 720 (keys), with a few corners that the check leaves out since. No traffic; gamepad and a real phone not tested.
- Plainest step, Tokyo, HD, processor slowed six times, 7efc397 against now, three runs each: drawing 12.1, 12.3, 12.5 -> 8.1, 8.2, 9.3 ms
  , game 7.2 to 7.5 -> 5.8 to 6.2 ms, draw calls 55 (up to 75) -> 35, triangles 137 000 -> 126 000 to 130 000. Wanted: 20 to 25 calls, 6 to 8 shaders;
  about 22 are used in one picture, 63 loaded.
- What it costs to look at: other cars are always the simple model, the taxi's panes are dark and opaque outside scenes, three kinds of
  people instead of six.
- `check-pops`, low: people jump at about 49 m in Cairo, 7 in five minutes (3 before); one appears at 10 m in New York (none before).
- Every pair of streets at 60 to 120 degrees, odd junctions too (`ANY=1`), keys, 33 ms: steered 2 to 12 m before the stop line 219 of 240 come round;
  steered at the line or up to 4 m behind it only 127 of 192. The usual set after the last change: 349 of 360.

### Shaders on the plainest step, 28 December 2026

- New York, until 8 s into the drive: 51 programs instead of 57, 1 long one with shine instead of 21, text of all shaders 2,760 instead of 3,653 thousand letters. Cars, driver and
  people have no shine there now; outside, from the seat, in the accident scenes and in the garage the pictures look almost the same (gloves and stretcher included).
- 26 to 28 draw calls while driving in New York and Cairo, 22 programs in one picture. Wanted: 20 to 25 calls, 6 to 8 programs.
- Whether a phone with a weak chip starts sooner by it has not been measured. A start on low that falls to the lowest has 36 to 38 calls in New York once the parts of the taxi
  are joined (with others being joined up to 61), against 26 to 28 when started there; about 120 is the picture right after the fall. Joining waited for twenty pictures, five seconds at four
  pictures a second; now 0.4 s are enough.
- Changing lowest, high, lowest, medium while driving: every shader was taken.
- No work is added per picture: in 300 driven pictures no material changed, and the chip gets the same commands as from 908ed33 (22 programs, 18 plain draws, 57 matrices). Time on a
  slowed processor scatters too much to show a gain.
- All nine vehicles on the lowest step beside 908ed33, front and rear: the paint is the clear yellow of the joined car from the first picture on; before, it was more orange until the parts were joined.

### Finer bodies, 28 December 2026: saloon and modern taxi, and the hatchback once more

- Built by `scripts/build-cars.mjs`: rolled panel edges, a shoulder and hollowed doors, square mirrors, tail lamps with depth. New for all three: wheels whose hub lies inside the rim, deeper grilles, panes
  that mirror more the flatter one looks at them, joints that take on the paint the more of the car one pixel covers. The saloon has a framed mesh grille, the taxi a lower intake.
  28,900, 26,300 and 28,700 triangles near. `src/config/hdModels.ts` lists them; the old bodies are only for `?look=old` and are not stored or shipped to portals.
- **Fault, also on the live site since 67470ca:** the simple shape of the finer hatchback, seen in traffic and at the kerb, was crumpled: with the rolled edges in it there were too many triangles for its limit,
  and pressed under it they folded. The simple shape comes from the plain body now. Looked at from the side at 4, 6 and 10 m in dark and light paint: saloon and hatchback; the taxi's is built the same way but
  was not seen there by itself.
- Seen on high and lowest, by day, at dusk and in rain at night; from the seat on high by day. Thin joints still break into dots close by, on the edge of the bonnet.
- Calls and triangles of the same drive in New York were measured with the first version of the two bodies (one run each): lowest 27 and 26 calls, 100 and 101 thousand triangles; low 147 and 143; high 537 and 572.
- `check-windows` had 14 faults on two cars because the check was older than the scenes: it stopped after 25 s, before the officer takes the money, and allowed 6.3 s for paying and leaving. Mended, all nine
  cars: hands meet, panes are down. Left: leaving the 4x4 takes 7.2 to 7.3 s (limit now 6.8).
- With the hatchback three of the player's nine vehicles have finer bodies; six still have the old kind.

### Finer bodies, second part: rickshaw, SUV and van

- Same builder, same kind of work. SUV: haunches, deeper doors, mesh intake. Van: flat sides with one pressed channel, framed grille, tall square mirrors. Rickshaw: lamps with housing, bowl, bulb and pane,
  tail lamps on a plate, pressed fields, deeper wheels. 24,400, 44,000 and 29,400 triangles near. Garage pictures are new.
- Mended on the van: floor, sill, bulkhead and door pocket went through the front wheels and showed as black bars; a strip under the window came through the front door. The old body has both.
- **Fault, also on the live site:** the simple shape of the rickshaw showed patches of light and dark: its thin sheets have two sides, which ran into each other when reduced. It has its own single sheets
  now, 1,677 triangles for 2,551.
- The simple shapes of all six finer cars and of pickup, 4x4, coupe, police car and motor rickshaw were drawn straight from the files, in dark and white, from the side at 4, 6 and 10 m: smooth.
- All six finer cars: the dark layer in the joints lies 11 mm deep in place of 22 and fades sooner. Most of the dots on the edge of the bonnet are gone.
- Same drive in New York on the lowest step, one run each, against d66679e: 33 and 33 calls, 142 and 143 thousand triangles. FPS on a device was not measured.
- Six of the player's nine vehicles are done; pickup, 4x4 and coupe follow.

### Finer bodies, third part

- Pickup, 4x4 and coupe have finer bodies: with them eight of the nine vehicles are done, the rickshaw is not. The engine room under the bonnet stood in the front wheels of the coupe; its walls end further in under a low bonnet.
  Behind a hanging bumper of the 4x4 the street showed where the lamp had been: the dark copy that stays has the lamp panes too.
- The rickshaw is a new model, see below. The attempt made with `build-cars.mjs` before it was not accepted; it is in commit a11d622.
- The number plate of the 4x4 sits under the left lamp, clear of the spare wheel.
- **Fault, also on the live site:** the right wheels of the player's car showed their inner side as long as the car was whole. All four are drawn from the shape of the first, and the half turn of the right
  ones was lost. `check-rims.mjs` measures the rims as they are drawn.

### Full round for the eight finer cars, 28 December 2026 (commit 873faf3, against d66679e)

- No faults: car, holes, headlights, damage, rims (lowest and high), smooth, corners, drop-off, crashes, pops, home, return 60 of 60, update, start-hard, portal; tsc and 148 tests.
- Faults that stay: `check-panels` motorcycle, motor rickshaw and bus, as before; `check-windows` leaving the 4x4 takes 7.2 to 7.3 s (limit 6.8); `check-accidents` 4 of 80 with a mark (the build before had
  2 of 80 in its one run; three of the places were not among those and are not looked into); `check-dropoff` with the rickshaw: getting in takes 1.9 s where 3 are asked for cars with doors.
- Seen once each in earlier runs of the day and not again: money not shown in time after an update with three tabs under load (13 later runs fine; the check now prints what is in the save), a dent on the
  4x4 with nothing there at 12 pictures a second (this round none). Causes not found.
- Same drive in New York, one run each, before and after: lowest 26 and 26 calls, 97 and 100 thousand triangles; high 136 and 112, 561 and 521. Offline store 14,828 kB, 389 more. FPS on a device not measured.
- New pictures: garage strip of the eight, payment, accident and officer on the site. The picture of the garage screen follows with the new rickshaw.

### The game in several tabs, 28 December 2026

- **Fault, also on the live site:** every tab wrote its own whole save. One that had been open since before took away what another had earned or bought, as soon as it wrote anything.
- Now a tab remembers the save it last had in common with the store. When it writes, it reads what is stored, adds what it has itself earned, spent and bought since, and writes that, all in one transaction
  of the database (`saveMerge.ts`, `saveManager.ts`). When it comes to the front it takes over what is new; a drive goes on. Each tab keeps its own choice of city and vehicle. The form of the save is the same.
- An unreadable save gives way to the backup, then to the copy in the local storage; before, the game began anew. A stored save that is older than the one the tab has seen is not joined.
- `check-tabs.mjs`: two and three tabs, a car bought, during a drive, offline, without a database, a damaged save. The live build failed the first six that were run on it, the new one passes all eight. Saves of two earlier builds open as before (120 of 120 returns), update and home ok.
- Limits: a tab with an older version of the game still writes over everything until it is loaded again. Two tabs that both spend more than there is end at nothing, with both purchases.

### The rickshaw from Blender, 28 December 2026

- Own model, built in Blender (`scripts/blender/rickshaw`) by measures and looks of rickshaws in Cairo; no maker's name, badge or logo, no taxi sign. The photographs are not in the repository.
- `scripts/fit-rickshaw.mjs` makes the game's file from it: turns surfaces that look inwards, takes out what cannot be seen, thins the rest (44,533 to 28,620 triangles with three wheels, 244 kB), lays the
  wiper low, and makes the simple shape for traffic from the same outline (1,671 triangles; the rickshaw before had 1,677). Dust and tone are in the points; the weave of the canvas is in the shader.
- The paint goes on the front of the roof and round the windscreen. The two looks by paint are gone.
- Measures in the game: wheelbase 2.1 m, 2.78 by 1.29 m for collisions. Seats, handlebar, view from the seat, wiper, payment, fine, getting in and out follow it; passengers duck under the hood.
- `check-limbs` finds an arm in the body or hood by up to 7 cm in a few pictures, and a foot 7 cm under the floor in one. `check-rims` looks at the front wheel from both sides.
- Plainest step, Cairo, the same drive, against d66679e: 28 draw calls before and now (most 32 and 32); 110 -> 114 to 117 thousand triangles,
  so **about 5 % more triangles** than before. Offline store 14,863 kB, all nine vehicles together about 424 kB more than d66679e.
- Full round on 490242e; after it sticker and flowers became one picture and the dry wiper part of the joined car, and holes, damage, rims, headlights, crashes,
  drop-off with the rickshaw, update, home and portal ran again. Not clean: `check-accidents` 1 of 80 (Cairo #17, every time: for three pictures after the hit the camera moves 0.3 m each, 6 m/s and a little; no car jumps);
  `check-windows` the 4x4 leaves after 7.2 and 7.3 s (6.8 allowed); `check-panels` motorcycle, small rickshaw and bus of the traffic;
  `check-dropoff` with the rickshaw says getting in takes 1.9 s, 3 are asked of cars with doors, and it has none. `check-rims` said "never joined" with two
  browsers running; the coupe passes alone.

### Small things after the release, 28 December 2026

- Slow leaving, not only of the 4x4 but of the SUV at 100 ms too: a door stood still when the hand was more than 3 cm from the handle, and the scene waited 1.7 s for it. A moving door
  may now pull a little ahead, and whose arm is too short takes a step of up to 9 cm. 7.2 and 7.3 s before, 5.5 to 5.8 now; `check-windows` passes everywhere for the first time.
- Rickshaw: the yellow roof goes in under the canvas; the reflector is silvery by day and the bulb goes under in it, on the plainest step its shades are darkened; the driver sits 7 cm further forward, his back came out through the partition behind him.
  The eye in the view from the seat stays where it was.
- Open: passengers of the rickshaw, arm and leg up to 7 cm in the body for one or two pictures. The opening is 40 cm wide. Tried and worse: getting in 6 cm further back and 7 cm
  further forward, turning before the step, more bending. The camera after the hit in Cairo #17 belongs to the work on tight corners.
- `check-limbs` finds dozens of hits on whichever car comes first in its list; as the second the same car has three. Read the first one with care.
- `check-pops`, low: one person in Cairo jumped 54 m away in one run (the rare case noted above, cause not found).

### What jumps, vanishes or appears: causes found, 28 December 2026

`check-pops` now says what moved a thing, watches the ambulance and the police car and the taxi itself, too, and with `HITS=50` has somebody run over every 50 s.
"Twice in about 35 runs", as said further down, was too kind: 5 minutes in one city had a hit in 3 of 24 runs on the live 56dc1a9 and 2 of 24 on 3a72862. With an accident every 50 s nearly every
run had several, on the live code as well. Six causes, each seen in the log before it was mended:

- **The taxi was thrown away at 400 m/s and more.** A car that was hit and pushed forgot where it had been pushed to: when it drove on it was back in its lane, up to 32 m away, in one step.
  Its body in the physics engine was swept there and took the taxi along. It drives on from where it stands now, and whatever is set down more than 6 m away is set down in the physics
  engine, too, not swept. A test holds this; it fails without the mend.
- The patrol car that takes over an accident was taken off the street first and set down up to 8 m away, or nowhere if there was no place. It goes on from exactly where it is.
- Ambulance and police stood at the end of their way in for one picture after the cut, then up to 17 m back to come in.
- The search for a start out of sight takes several pictures, and the player looks elsewhere by then. It is looked at again at the end, up to five times.
- People were put out of sight, then moved 1 to 1.5 m aside to stand or talk, into sight.
- A line of sight that only just touched the corner of a house counted as hidden. A metre to every side has to be hidden as well.

After it, on the final code: 5 minutes in one city, **0 of 40** runs with a hit; with an accident every 50 s 1 of 36. That one is open: the player had driven on, and the hurt person was gone 70 m
away as the ambulance left. When no start out of sight is found in five tries the ambulance still appears in sight. All at the low step, by processor; no real phone.
`check-accidents`, Tokyo and Cairo, three times: 7 of 120 with a fault before, 9 of 120 after, the same places (Tokyo #5, #9, #14, Cairo #11, #17); in Tokyo #9 no ambulance finds a way.
`check-steady` fails in one or two cities by 3 to 4.2 % of movement in the picture, before and after.

### The game step on the plainest step, 28 December 2026

- Tokyo, 60 s of driving, processor profile, two runs each in turn, measured against the physics engine in the same run because this computer is not equally fast at all times: everything
  but the physics engine 3.50 and 3.62 -> 3.15 and 3.11 times its time, so about 12 % less; walkers about a quarter less; choosing the pieces of the city 0.28 -> 0.03. No real phone.
  **Not seen in the whole:** a second measurement, processor six times slower, four runs each in turn, found 4.7 ms for the game step before and 4.6 after, with single runs 1 to 2 ms apart.
- Done: walkers look closely only at cars that are near; the pieces of the city are chosen again after a metre of way; the driver is not moved behind panes that nobody sees through (after the measurement).
- What is left is spread out: physics engine a quarter, walkers 15 %, traffic 12 %, all others below 6 % each.
- `check-pops`: twice in about 35 runs of five minutes in one city a person stood somewhere else at once, 31 and 59 m away; it did not come back in 18 runs made to catch it. Cause not found: open.

### After an accident, and the camera, 28 December 2026

The owner's phone (ac4975f, Tokyo): after a hit with a motorbike the game hung, the taxi turned away by itself, and help was "on its way" for ever.

- Hang: the search for the places of ambulance and police was done in one picture. It now stops several hundred times a second of play and goes
  on in the next picture. Longest step after hitting a two-wheeler on this computer: 210 ms before, 29 ms in 22 accidents now (median of the
  longest 16 ms, two runs side by side). One search, for an ambulance whose place was taken, still took 1.4 s in one of 40 accidents at one place; it is spread too.
  **The wanted 3 ms are not reached**: the picture of the cut itself takes 10 to 25 ms, and about 20 to 60 steps of an accident take more than 3 ms.
- Stuck: `scripts/check-hang.mjs`, 25 accidents in each city on roads, pavements, in corners and off the road, half of them with the foot still down:
  all 100 scenes begin and end; the taxi stands for at most 5.7 s before. On weak devices a rider who was hit could
  vanish without any help coming, because no figure was free; that is mended.
- The taxi keeps its line: 0 to 3 degrees within 1.4 s of hitting a bicycle, scooter or motorbike (38 and 47 before), from behind and from the front;
  from the side only a few cases could be set up. More only where it runs into a car or a post right after.
- Draw calls with the ambulance near, plainest step: 116 -> 58 to 65; with the police car 99 -> 68.
- Camera: `scripts/check-steady.mjs`, a careless player. The distance in space changes by more than half a metre 60 to 73 times a minute before, never now;
  over the ground by more than a metre at most 1.3 times a minute. It never looks down steeper than 35 degrees while driving (up to 21 % of the
  time in the first version of today) and climbs at 1.3 to 2.9 m/s (1.5 wanted). Before a wall it goes round, then up, then nearer, down to 5.5 m. How much the taxi
  moves in the picture on a straight: 95 of 100 pictures under 1.3 to 5.8 % of the height a second; what is over 3 % is the step of a kerb.
- `check-smooth` is even at every pattern; its gap now counts from the middle of the taxi, round which the camera swings.
- `check-camera`: leaves hide the taxi in 1 of 100 places or fewer (4 this morning). Standing in tight corners the camera still jumps by more than 0.6 m
  between two pictures: 12 times in 2070 places.
- `check-corners` 703 of 720 turns made; `ANY=1`, Tokyo, 130 ms: 65 of 90 before, 66 of 90 now. `check-pops`, low: one person jumps at 41 m in
  New York, nothing in the other three cities. Both were run just before the last changes to the camera.
- `check-accidents`, low, 10 in each city: 39 of 40 without a fault, one a tenth of a second too long.

### A page to read at the root, the game at /play, 28 December 2026

- `scripts/check-home.mjs`, new build against the live one (5561a5b): a new visitor loads no line of the game; the film is the small one on phones
  (1.7 MB, computers 3.5 MB), stops out of sight and stays away for those who want no motion or save data. Players of the live version see
  "Continue playing" and find their money, online and offline. The installed game and old links with `?city=`, `?look=`, `?fps=`, `?debug=` go to `/play` once.
- One rough edge: whoever looks at the new page once and loses the connection in the same moment still has the old worker. It answers `/play` with
  "No connection" and a link, and one press more starts the old game.
- First big picture on an imitated phone (4x and 6x slower processor, 1.6 Mbit): 1.1 s; at 0.7 Mbit 3.3 s. Not measured on a real phone.
- A display-mode of an installed app was imitated in the test, not a real installation.
- `check-update` with one and three tabs ok; the itch.io build has 117 files and `check-portal` is ok.

Hitting a car beside its middle at 40 to 60 km/h turned the taxi by up to 50 degrees within three seconds, and right after hitting a scooter that looked
as if the scooter had done it. Now at most 10 degrees in 8 cases (Tokyo, New York; before 10 cases). A two-wheeler alone: 0 to 4.

The bill of a day (Career, Today; and once between the pause menu and the main menu). Missing until now: police fines stood in no list, and nothing was summed
over a day, only single rides and the last 50 bookings. The save has a new optional field `day`; older saves begin with an empty one on the first ride. A test
adds the bill up against the wallet. Vehicles, upgrades and paint are left out of it on purpose.

### The sharper picture as the normal look, 28 December 2026

`?look=hd` is now what everybody gets, on every step and in all four cities; `?look=old` shows the picture from before and is not stored for playing offline.
Against the live build 5561a5b:

- Offline store 14.77 MB, before 14.80. First visit until driving 6.0 MB, before 4.8. itch.io ZIP 9.7 MB, before 12.5 (before the old people were left out).
- Memory on the lowest step, New York: 161 MB, before 164 (counted from what the game asks for, no real phone).
- **The first start is slower**: imitated phone, 9 Mbit, processor 4 times slower, until driving 23 to 24 s, before 17; second visit 12.5 to 14 s, before 10. `?look=old` is as
  slow, so it is not the picture but the work that is done before driving instead of during it.
- **A shorter start, afterwards.** Seconds from pressing Drive until the loading picture is gone; imitated phone, processor 4 times slower, 9 Mbit, 80 ms, software
  graphics, builds measured in turn, three runs each (two for the last one after 8 s), all within 0.6 s of each other. No real phone.

  | | 5561a5b (old picture) | 2258dc7 | 0c3ce6b | now |
  | --- | --- | --- | --- | --- |
  | pressed at once | 10.4 to 10.6 | 16.3 to 16.8 | 14.5 to 14.6 | 13.0 to 13.2 |
  | after 8 s in the menu | 0.4 to 0.5 | 7.6 to 7.8 | 5.7 to 6.1 | 4.6 |

  So it is shorter, and still longer than before the sharper picture. An earlier number for 0c3ce6b (21.6 s against 24.2) was one run each and is withdrawn.
  **Another measurement does not confirm it at full sharpness** (820x390 at ratio 2, gzip, three runs in turn): pressed at once 10.6 to 11.8 now against 10.8 to 11.3 for 2258dc7,
  so no difference; after 8 s in the menu 1.7 to 4.3 against 2.4 to 3.5, which scatters too much to say. Better there: the longest picture in the first 6 s, 237 to 380 ms against
  439 to 602. Without a graphics chip the drawing probably covers the rest. Only a real phone can settle it: `?fps=1` now shows the seconds from Drive to the first picture and the two longest parts.
  Done: the city's map no longer waits until the browser has read the manifest to answer whether the app is installed; the first picture is drawn behind the loading picture
  while cars and people are being built, with the canvas taken out of the page meanwhile, because the page otherwise waits for the chip and the building with it; files of cars,
  people and the city's parts come while the houses are built; no lists made a hundred thousand times for the pavements; no clouds painted behind a photographed sky; no sky
  unpacked twice; the graphics chip is asked for messages once, six seconds later, instead of for every program.
  Not waiting for cars and people at all would save about another 1.5 s, but they would then be built while one drives: 134 pictures instead of 153 in the first twelve seconds
  on the slowed processor, one run each; so it stays.
- **Name of one city, streets of another**, found by the owner: whoever chose another city while the game was still starting saw "Tokyo" and yen over the streets of New York.
  The start wrote its own city over the choice. The last choice counts now, one city is built after the other, and if one cannot be built the game goes back to the former city
  with its name and money. `check-city-pick`: chosen early, two chosen in a row, building breaks off.
- **A plain white wall in New York**, in the same picture: the street front of a glass tower by day. Seen along the street the glass mirrored nothing but bright sky, and its windows
  were gone; by day that was so while driving too. Such walls mirror less at a flat angle now, and panes and frames differently.
- Towers at the end of the street stood orange before a grey violet evening sky. The evening haze has the colour of the photographed sky now, in all four cities.
- Seen in pictures: four cities by day, dusk, night and rain on high and low; nine vehicles in every city from behind, from the seat, with a passenger getting in and paying.
  In the tuk-tuk and the 4x4 the passenger's face was hidden while paying; the camera stands elsewhere there now.
- There are nine figures now instead of twelve, six of them for people in the street: the same faces come back more often.
- `check-panels`: 3 faults (motorcycle, motor rickshaw and bus in traffic), the live build has 28. `check-camera`: 12 jumps in tight corners, as before.
- The gameplay video on `/gameplay.html` was recorded anew the same day (45 s, 14 MB, high step, picture by picture), and the five pictures in `docs/launch` are those of the guides.
  Takes in which the driver breaks a rule or the limit are thrown away by the recorder; the accident was set up, the lane ahead in New York cleared, and signals begin with green.
  Cover and devlog pictures in `docs/launch` are of the present game too.

### A build for CrazyGames, 28 December 2026

`PORTAL_NAME=crazygames npm run build:portal` makes `dist-crazygames/` and `sawari-crazygames.zip` (95 files, 16.1 MB, ZIP 9.4 MB). Nothing is uploaded from here.
Whether a build is this one is known while building (`CLOSED` in `src/config/paths.ts`), so the site and itch.io do not carry it: their code grew by 143 bytes.

- No link to the site or another portal, no Tag Manager, no feedback form (its code is not in the folder), no service worker, no install button, no full screen or turning of its own.
  Links lead only to the credits of the map and to licence files. The driver's guide is left out; privacy and terms are short texts inside the game, for this build only.
- Touch controls when the finger is the main pointer, or after the first touch. A small frame no longer counts as a small device there. Keys and wheel do not move the page around the frame.
- `scripts/check-crazygames.mjs`, in a frame on another origin: a whole ride with not one request to anybody else; every screen at nine sizes from 800x450 to 1920x1080 with letters of at
  least 11 px, nothing cut off, every button to be hit; every button of every menu, title and pause, pressed once, and something has to come of it; a laptop with a touch screen (its main pointer is pretended, this browser calls every such device a phone); a phone; no storage; no 3D.
- A test holds the taxi to the same way at 60, 144 and 165 pictures a second, 9 s with turns, within 1.5 m.
- From the first request to driving, one click, on this computer: 6 s, 8 s at 20 Mbit/s, 14 s at 5 Mbit/s with 80 ms; 8 to 10 MB until then.
- Not tried: the portal's own frame and its test tool, Safari, and the sound after a call on a real iPhone (the code for it is there).
- Found by it and mended for all builds: the cross on the hints of the first drive let every click through.

### Houses that hung in the air, 29 December 2026

- Tokyo, Jingu-dori towards Tamagawa-dori: a house of five floors with nothing under it. Not the map's doing but ours: `build-city-data.mjs` lifted every larger house that a street runs under to 6 m and
  put nothing below. Four in Tokyo, none elsewhere.
- By the map itself other parts begin above the ground; most rest on the part below. In all, parts that begin more than 1 m up: New York 183, London 390, Tokyo 4, Cairo 3.
  Under these nothing or too little stood: Tokyo 4; New York 6, among them a block at the edge of the map that ended 15 m above the ground; London 40, most of them Charing Cross station from 7 m up.
- `scripts/lib/carry.mjs`: the parts go down to the ground wherever neither street nor pavement (3.4 m beside the kerb) nor water is, so that a street runs through a passage; two "roofs"
  over the wide Tamagawa-dori, five-floor blocks before, are bridges of one glazed floor on ten columns. Walls and columns are solid for the taxi and for walkers.
  Beams under whatever a street runs below. `scripts/carry-raised.mjs` did it to the finished files, `build-city-data.mjs` does it for new ones; the raw map data was not fetched again.
- Left as they are: ledges and crowns above 16 m that touch their tower (New York 20, London 43), and in London, beyond the end of the map and mostly in the river, the parts of the big wheel and its neighbours.
- What stands there in reality was not looked up: the height of the bridges and the passages are a guess that fits the streets.
- A test looks at all four files: no part below 16 m over nothing, no column nearer than 3 m to a street. It fails on the files of before. Pictures: `docs/look/raised-houses.webp`, before on the left.
- Plainest step, the same drive: Tokyo 33 draw calls before and now, 142 -> 144 thousand triangles; London 31 -> 30, 85 -> 86. The files of what is seen from where (`cities/seen`) were worked out anew.

### The new rickshaw everywhere, 29 December 2026

- The gameplay video was recorded again, all ten clips, with today's cars: the fare at the new rickshaw, the rickshaw in the garage, the view from the seat in motion through a corner. 45 s, 13.5 MB.
- Start page: Cairo's picture shows the rickshaw from in front; the last 3.4 s of the film a passenger who gets into it. The first 11 s of both films are the same data as before.
  City list, `docs/launch` and the poster of the video are new, too. The page about taxis in Cairo keeps its taxi: a rickshaw in its traffic was tried and gave only bad pictures.
- **Found while filming, in the live game since the rickshaw from Blender: passengers stood up through the hood**, the head up to 1.96 m high under a roof of 1.74. They come in with bent knees now,
  the highest point of the head under 1.7 m. `check-limbs` had not looked at canvas; it does now. Still open: arm, thigh or shin up to 8 cm in the body for one to four pictures.
- The motorcycle rickshaw of the traffic: a bent roof on bows, steel round its painted sheets, a mat, reflectors, a number plate. 22,159 triangles near (22,900 and more before), 2,826 far (2,981).
  `check-panels` counted two sheets in one place as a hole; tyres and mudguards of all two-wheelers have their inner side a little further in now. The motorcycle and the bus are still marked.

