# Genuine Sawari gameplay footage required

This Remotion composition deliberately does not fabricate gameplay. Put real screen recordings from the current game build in this folder, then map them in `promo-video/src/Root.tsx`.

Recommended MP4 clips (H.264, 1080p or higher):
1. `01-driving.mp4` — third-person drive through a populated street; show traffic, pedestrians and HUD.
2. `02-dispatch-ride.mp4` — automatic dispatch offer, accept, pickup marker/navigation, then drive.
3. `03-garage.mp4` — vehicle selection, paint and an upgrade.
4. `04-career.mp4` — completed fare, earnings, wallet, XP or driver priority.
5. `05-mobile.mp4` — real mobile gameplay showing touch steering/pedals or tilt.
6. `06-offline.mp4` — install/offline demonstration only if verified in the current live build.

Capture 8–20 seconds per clip, ideally 60 fps. Hide browser chrome and notifications; don't show personal data. Keep the recording genuine; don't accelerate gameplay to imply unrealistic physics or dispatch timing.

Map the six clips in this order in `Root.tsx`: `[01-driving, 01-driving, 02-dispatch-ride, 03-garage, 04-career, 05-mobile, 06-offline, 01-driving]`. The intro and end-card reuse the driving clip. Add an optional licensed music track at `public/audio/music.mp3` and set `music: "audio/music.mp3"` in `Root.tsx` if you have rights to use it. The current preview intentionally displays footage-needed slates until real recordings are supplied. Do not publish the placeholder preview as the final advert.
