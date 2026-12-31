# Audit checklist

For the auditing session. Check by running the build, not by reading the report. Verdict per gate: passed, passed with remarks, or back to work, each with file, picture or number.

## Every gate
- [ ] Clean clone: `npm ci`, type check, tests and build all pass
- [ ] Nothing outside `surjani-town/` changed; Sawari's `dist/` is byte for byte the same with and without the folder; no secrets; no raw data over 10 MB in git
- [ ] No console errors in ten minutes of automatic play
- [ ] Every claim in the devlog of this gate can be repeated
- [ ] New assets are in the inventory with licence and link; Blender scripts rebuild them

## Geography
- [ ] Ten random junctions agree with OpenStreetMap to within 3 m
- [ ] Sector names only where the map has them; edges described as derived
- [ ] No building stands on a road; no floating or sunken house in 200 random samples

## Streets
- [ ] Every street has a profile with a grade; no two alike in a sector
- [ ] Grade A streets compared with their photo from the same position and angle
- [ ] Houses and floors agree with Google Open Buildings: 200 random buildings per sector, position within 3 m, floors within 1; grounds and parks stay free
- [ ] Nothing imagined is called real, in the game or on the website

## Looks
- [ ] Judged at 100% size, from two metres and in motion, not from small overview pictures
- [ ] Beside the owner's photo at the same angle: list the three things that give the game away; no pass while one of them is people, light or interface
- [ ] The owner has seen the sample and agreed
- [ ] Eight fixed camera points in the gate's sector (from Sector 7 on also in 7B, against the video), at noon, evening, night and overcast, compared with the reference
- [ ] In any view at most two houses with the same front, never side by side
- [ ] Contact sheet of every model from four sides: proportions, holes, flipped faces, stretched textures
- [ ] People: feet do not slide, clothes do not cut through legs, no unnatural joints
- [ ] Vehicles: wheels turn and steer, driver sits rightly, nothing sticks through the body
- [ ] Urdu signs spelled rightly and joined rightly; no brand, party name, real phone number, face or plate
- [ ] No flicker, no visible popping within 40 m

## Play
- [ ] Walk, run, jump, stairs, plinths, narrow lanes, corners: no falling through, no sticking
- [ ] Camera never inside a wall
- [ ] Enter, drive and leave every vehicle; leaving never puts the player into a wall
- [ ] Traffic neither blocks for good nor drives through people
- [ ] Two stars open the next sector; closed sectors cannot be entered; progress survives reload, update and airplane mode

## Website
- [ ] `/` shows the site, `/play` the game alone; Play now works from every page with mouse, touch and keyboard, and Back returns
- [ ] Every page of the list exists, is in English, says something of its own and is linked; no dead link; wrong addresses give 404
- [ ] Film and pictures come from the real game; no claim that the game does not keep
- [ ] Pages are complete with JavaScript off; titles, descriptions, canonicals differ; sitemap, robots, llms.txt and ads.txt right
- [ ] JSON-LD valid and in agreement with the visible page
- [ ] No ad or tracker on `/play`; none before consent where the law asks for it
- [ ] Site does not download game files; loading and layout figures within the limits; readable on all sizes, contrast at least 4.5
- [ ] Bio holds only facts the owner gave

## Feels like a game (`/play`)
- [ ] Every player-facing text is English and proofread; street signs excepted
- [ ] Ten screenshots of menus and HUD shown without context: none could be taken for a website
- [ ] The live world is behind start screen, main menu and pause
- [ ] Whole game can be used with keyboard alone, with touch alone, and with a gamepad
- [ ] No text selection, long-press menu, pull to refresh, zoom or default control anywhere
- [ ] Buttons answer with sound and motion; HUD hides what is not needed
- [ ] Rewards and opening of a sector are staged, not a plain message box

## Weak devices
- [ ] Draw calls, triangles, texture memory and downloads within the budget of each level, at the worst place of each sector
- [ ] Memory level after crossing between sectors twenty times
- [ ] Playable with the processor slowed six times in the browser tools
- [ ] Frame rate on a real cheap phone, reported by the owner

## Screens
- [ ] 320x568, 360x800, 390x844, 844x390, 768x1024, 1366x768, 1920x1080, 3840x2160: nothing cut off or overlapping
- [ ] Rotation while playing; notch; text at 200%
- [ ] Two thumbs at once: move and look, move and jump

## Offline and hosting
- [ ] Installable; after the first visit the start sector plays with the network off
- [ ] Opened sectors play offline; a broken download goes on or starts again
- [ ] A new version does not lose progress or mix old and new files
- [ ] The public address was opened and played, not only built
