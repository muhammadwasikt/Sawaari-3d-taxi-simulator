# Realism round: before any further job or sector

On 2026-12-31 the owner looked at the pictures and said: people look like dolls, not like real humans; the interface is basic and not that of a game; many other things do not look real. **The owner is right, and the auditor passed G2, G3 and the interface too early.** Those passes hold for technique, not for looks. New jobs, side jobs and Sector 2 wait until this round has passed. Small faults in the existing jobs may be mended.

## Why it looks like dolls (looked up in the code, tried out)

| Cause | Now | Available |
| --- | --- | --- |
| Source | Sawari's shrunken copies of the figures (`tools/decode-people.mjs`) | Microsoft Rocketbox originals, MIT: 6,700 to 9,000 triangles, 2048 px colour, normal and specular for head and body, hair as cards with alpha |
| Pictures | everybody in one sheet of 1536 x 2688, cells of 384 px, no normal map | 1024 px each for head and body near the eye |
| Material | `StandardMaterial` with own light, everything equally dull | PBR with light from the sky, roughness from the specular map, light through ears and nose |
| Movement | clips made by hand | 417 recorded motions for the same skeleton, released with the library in April 2022 (its README) |
| Face | frozen | versions with facial shapes: blinking, talking, looking |
| Fit | skin made darker by one factor, few faces | skin, hair, eyes and beard painted for people of Karachi, at least 12 faces |

Tried by the auditor in Babylon on this machine: the original `Male_Adult_08` with colour, normal and roughness at 1024 px and sky light shows folds, seams, buttons and skin where the game shows a smooth doll. One figure is 0.7 to 1.3 MB as GLB with WebP. The files are read from raw.githubusercontent.com: `Assets/Avatars/Adults/<name>/Export/<name>.fbx` and `/Textures/<mNNN|fNNN>_<head|body|opacity>_<color|normal|specular>.tga`; Blender imports the FBX.

These figures are over ten years old. If something better with a clear licence is found (MakeHuman bodies with good skins, for example), compare it in the same picture and take the better one. Never use scans or faces of real private persons.

## R1: people
- New pipeline from the originals. Local clothes made on these bodies, with folds in a normal map baked from a cloth simulation of high resolution, woven cloth pattern, seams, cuffs, buttons, side slits, wear at the hem. No single flat colour.
- PBR for people on Medium and above, eyes that shine and look at the player, blinking, lips that move while talking, soft hair edges, beard as cards, fingers that hold things.
- Recorded motion for walking (several gaits, men and women), standing, talking with the hands, sitting, riding; feet planted by correction to the ground.
- Real shadows on the ground, not blots.
- Near the eye: Medium 2, High 5, Ultra 10 people in full detail; farther ones as now. Low keeps its light figures, but with better pictures.

## R2: light and materials of the town
- PBR and sky light for walls, ground and vehicles on Medium and above; contact shade (SSAO or baked) at every foot of a wall, under ledges, steps, stalls; bounce of warm light from the ground.
- Sky with real clouds (Poly Haven HDRI, CC0). Colour grade measured against the owner's photos: same white of the sky, same dust.
- Edges: no razor-sharp boxes near the player. Bevelled corners, broken plaster, crooked lines, uneven roofs, sagging cables.
- Second layer everywhere: stains under windows, dust along the ground, hand marks on gates, posters without parties, repairs, tyre tracks, wet drains. Windows with reflection and depth.
- Vehicles: paint with reflection and dust, real lamps and glass, scratches, mud flaps, painted ornament on rickshaws, true shadows.
- Trees: more leaves, light through leaves, movement in the wind.

## R3: interface of a real game
The present one is good lettering on a dark gradient. It lacks depth, pictures and life.
- **Main menu:** the player's figure stands in the living street in close light, idle motion, camera with depth of field. Menu entries with icons, state (sector, stars, money, last place) and movement; not a list of words.
- **Own set of drawn icons** in one style for jobs, vehicles, shops, stars, money, settings, buttons. No plain text where a game shows a picture.
- **HUD:** framed minimap with north, icons and height; card of the current job with portrait and steps; money with coin and counting; stamina; round speedometer with needle for vehicles; hint buttons drawn as keys, pad buttons or touch icons; hits, gains and warnings that move.
- **Touch controls** as drawn, layered buttons with icons and pressed state, not circles with words.
- **Pages** with pictures: map with filters, garage with a turning vehicle, album of places found, jobs with portraits, sector map as a 3D table.
- **Talk:** framed portrait or close camera, name plate, text that appears with the voice rhythm, answers with icons.
- **Material:** painted metal, enamel, rivets, chrome and mirror work of Karachi truck art as real drawn surfaces with light on them, used sparingly in frames; every screen with entrance and exit motion and sound.
- Try three directions as pictures first and send them to the owner to choose from. Do not build all screens before the choice.

## R4: proof
1. First only a sample: **one lane, three people, one rickshaw, one HUD.** Pictures from the running game beside the owner's photos P2, P3, P4 and P8 at the same angle and height.
2. The auditor looks at 100% size, near and in motion (film of 20 seconds), and shows it to **the owner, who decides**. Only then is it carried over to the whole sector.
3. Budgets stay for Low. A second pack with fine pictures, at most 30 MB, is fetched after the start on Medium and above, so that the start stays under 15 MB.

## Limits, to be said openly
Browser and phone do not give the picture of GTA V. The aim is that nobody says "doll" or "website" any more, and that somebody from Surjani recognises the lane.
