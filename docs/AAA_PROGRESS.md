# AAA transformation: progress

Branch `claude/aaa-transformation`, from `main` at 078d5d0. Started 30 December 2026. The brief has ten phases; phase 0 mends what the audit of `main` measured.

There is no graphics chip where this is built (software renderer). Frame rate on a device is therefore **not measured** anywhere below. What is measured: script time, draw calls, triangles, memory and evenness of motion.

| Phase | What | State |
| --- | --- | --- |
| 0 | Faults measured on `main` | done but for the open backs of motorcycle and bus (with phase 3) and the old media (at the end) |
| 1 | Technical and visual audit | next |
| 2 | Rendering and graphics quality | |
| 3 | Vehicles and materials | |
| 4 | City environments | |
| 5 | People and animation | |
| 6 | Physics and camera | |
| 7 | Sound and world | |
| 8 | Performance | |
| 9 | Interface | |
| 10 | Full regression round, media, report | |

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
- Accident: 30.7 s in Tokyo and Cairo (31.1 to 31.2 before, limit 31). The hands of the medics are still up to 23 cm from where they should be while strapping and raising; for phase 5.
- IndexNow: both key files stay, the test checks that each names itself, the script names the key it sends.
- `npm audit`: 0 findings (4 before). `glob` below `workbox-build` is lifted to 15 by an override; vite-plugin-pwa stays at 2.0.0.
- README and a workflow for types, unit tests and build.
- `check-windows` could not run any more since the notes go from hand to hand (`deal.across` is gone). It runs again, but its limits for the distance of the hands belong to the animation before that; `check-hands` measures the new one.

### Known limits

- `check-hands` fails on `main` and here: up to 2 mm of skin in the notes with one figure (man_b), and 2 to 4 mm in one to three pictures when notes are put away.
