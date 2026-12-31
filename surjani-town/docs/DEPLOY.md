# Test link on Cloudflare

Surjani Town is a Cloudflare project of its own, named `surjani-town` (`wrangler.jsonc` in this folder). It shares nothing with Sawari's project or domain. Nothing has been published yet: this needs the owner's account.

## Qadam (owner ke liye)

1. dash.cloudflare.com kholein aur login karein. **Workers & Pages** mein jayein, phir **Create**.
2. **Import a repository** ke samne **Get started** dabayein, GitHub account chunein, phir `sawaari-3d-taxi-simulator`.
3. Yeh bharein:
   - Project name: `surjani-town` (bilkul yehi, warna build fail hoga)
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Root directory (ya Advanced settings mein **Path**): `surjani-town`
   - Branch poocha jaye to: `claude/surjani-town-game`
4. **Save and Deploy**.
5. Agar branch nahi poochi gayi to pehla build fail hoga, kyun ke `main` mein yeh game nahi hai. Yeh khatre ki baat nahi: project ke **Settings > Build > Branch control** mein production branch `claude/surjani-town-game` karein, phir build dobara chalayein (retry).
6. Link `https://surjani-town.<aap ka naam>.workers.dev/play/` jaisa hoga. Sawari wale project ya playsawari.online ko na chherein.

Button names were taken from search results of Cloudflare's documentation on 2026-12-31; its site could not be opened from here, so a word may differ on the screen.

## For the builder

- `npm run build` writes `dist/`; `pwa.ts` packs the `.bin` files and writes the list of files into `play/sw.js`.
- `public/_headers` keeps every page out of search engines. Take the `X-Robots-Tag` line, and the `noindex` in both pages, out when the website is ready, not before.
- Checked with `wrangler deploy --dry-run` and `wrangler dev`: headers, redirect of `/play`, 404.
