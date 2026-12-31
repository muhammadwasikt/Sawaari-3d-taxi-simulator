# Files and code from others

| What | Author | Licence | Source |
| --- | --- | --- | --- |
| Roads, lamps, stops in `public/packs` | OpenStreetMap contributors, via Overture Maps | ODbL 1.0 | https://docs.overturemaps.org/attribution/ |
| Buildings and heights in `public/packs` | Google Open Buildings v3 and 2.5D Temporal | CC BY 4.0 | https://sites.research.google/open-buildings/ |
| Anton (font) | The Anton Project Authors | OFL 1.1 | https://www.npmjs.com/package/@fontsource/anton |
| Textures: asphalt_04, gravelly_sand, sandy_gravel_02, painted_plaster_wall, painted_metal_shutter, green_metal_rust, marble_tiles, concrete_wall_008, bark_willow (recoloured) | Jenelle van Heerden, Sergej Majboroda, Dario Barresi, Rob Tuytel, Amal Kumar, Rico Cilliers, Charlotte Baglioni, Dimitrios Savva | CC0 | https://polyhaven.com/textures (page = name) |
| Heads, hands, feet, shirts and basic movements of the people, from Sawari's `public/assets/people/hd` | Microsoft Rocketbox | MIT, notice in `public/LICENSES.txt` | https://github.com/microsoft/Microsoft-Rocketbox |
| Sample of the realism round: bodies, faces, clothes and recorded movements in `public/packs/folk` (Male_Adult_05, 15, 17, Female_Adult_06), recoloured, waistcoat own | Microsoft Rocketbox | MIT, notice in `public/LICENSES.txt` | https://github.com/microsoft/Microsoft-Rocketbox |
| Sky in `public/packs/sky`: kloofendal_38d_partly_cloudy_puresky, sun and ground replaced | Greg Zaal, Jarod Guest (Poly Haven) | CC0 1.0 | https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky |
| `public/textures/fine`: concrete_pavers_03, plaster_grey_04, recoloured | Charlotte Baglioni, Rob Tuytel (Poly Haven) | CC0 1.0 | https://polyhaven.com/textures |
| Film curve in `src/world/fine.ts`, after AgX | Troy Sobotka, Benjamin Wrensch | MIT | https://iolite-engine.com/blog_posts/minimal_agx_implementation |
| Rickshaw model `assets-src/blender/rickshaw.glb` | own, from Sawari's `scripts/blender/rickshaw` | own | this repository |
| Rubik (variable font) | The Rubik Project Authors | OFL 1.1 | https://www.npmjs.com/package/@fontsource-variable/rubik |
| Noto Nastaliq Urdu (street signs only) | The Noto Project Authors | OFL 1.1 | https://www.npmjs.com/package/@fontsource/noto-nastaliq-urdu |
| Babylon.js | Babylon.js contributors | Apache-2.0 | https://www.npmjs.com/package/@babylonjs/core |
| Rapier | Dimforge | Apache-2.0 | https://www.npmjs.com/package/@dimforge/rapier3d-compat |
| React | Meta and contributors | MIT | https://react.dev |

All other models, textures (blocks, grooves, split stone, tiles, corrugated sheet, grass, litter, goods, leaves), signs and sounds are made by the scripts in `assets-src`, `tools` and `src/core/sound.ts`.

The owner's reference video is looked at only; no frame, face, plate or number from it is in this repository.

## Where each figure of the sample comes from

All from Microsoft Rocketbox (MIT, notice in `public/LICENSES.txt`), repository of 2020 with the motions of 2022. Rebuilt by `assets-src/blender/build_folk.py`.

| Figure | Head | Clothes and hands | Motions |
| --- | --- | --- | --- |
| player | Male_Adult_17 | Male_Adult_15, dyed slate blue | m_idle_neutral_02, m_gestic_talk_neutral_02, m_walk_neutral |
| elder | Male_Adult_05, skin and eyes darkened; cap of Male_Adult_15 | Male_Adult_15; waistcoat with weave, buttons and pockets own | m_idle_neutral_03, m_gestic_talk_relaxed_01, m_walk_slow_01 |
| woman | Female_Adult_06 | Female_Adult_06, dyed, prints own | f_idle_neutral_01, f_gestic_talk_neutral_02, f_walk_neutral_01 |

We made no likeness of any person and used no picture of anybody from Surjani. The library publishes its figures as generic avatars without names; whether its makers worked from photographs of models is not stated in what we have read, so we cannot vouch for that.
