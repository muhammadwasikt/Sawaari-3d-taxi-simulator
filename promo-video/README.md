# Sawari Remotion promotional video

A standalone Remotion project on its own branch. It does not alter the game runtime, game assets, physics, PWA, ads, or production build.

## Setup
```bash
cd promo-video
npm install
npm run studio
```

## Render
```bash
npm run render
npm run render:vertical
```

Studio includes a 60-second 1920×1080 landscape composition and a 1080×1920 vertical composition, both at 30 fps. MP4 outputs are written to `out/`.

## Footage required
This is a motion-graphics edit with dedicated gameplay windows. It intentionally displays clear footage-needed slates until actual game recordings are added. Follow `public/footage/README.md`, then map the recordings in `src/Root.tsx` before rendering a publishable advert.

Feature messaging is based on the current source in `src/sim`, `src/game`, `src/pwa`, `src/data/cities.ts`, and `src/ui/appUI.ts`. Verify each feature in the live build before publishing, especially offline availability and city downloads.
