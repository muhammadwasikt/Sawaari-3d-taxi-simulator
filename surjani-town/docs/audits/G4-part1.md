# Audit of G4, first part: offline play and test link

Commit 845cf8b, audited 2026-12-31. **Ready for the owner's Cloudflare project.** G4 as a whole stays open: no public address yet, no real phone, no website.

- Clean install, build, 16 tests; nothing outside the folder changed.
- `check-offline.mjs` repeated: the game starts and runs with the server stopped; a new version fetches one file and keeps settings; a broken download fetches only what is missing.
- Served by Cloudflare's own tool on this machine: `/play` leads to `/play/`, wrong addresses give 404, every page says noindex, the service worker is never held back.
- Size: 16.7 MB in all, about 11.8 MB as sent; the limit for the start is 15 MB.
- `DEPLOY.md`: project name, root folder, build and deploy command agree with `wrangler.jsonc` and with Cloudflare's rule that the name must match. The words on the buttons could not be checked.
- The project must follow the branch `claude/surjani-town-game`; `main` does not hold the game.
