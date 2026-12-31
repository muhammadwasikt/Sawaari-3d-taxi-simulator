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
- Every page is kept out of search engines until `SITE_INDEX` is set (below). `/play/` keeps its own noindex.
- Checked with `wrangler deploy --dry-run` and `wrangler dev`: headers, redirect of `/play`, 404.

## Settings for later

Set in the Cloudflare project under Settings, Build, as build variables; each is optional and takes effect with the next build.

| Name | Meaning |
| --- | --- |
| `SITE_URL` | The final address, `https://...` without a slash at the end. Gives canonicals, share pictures and the sitemap their address |
| `SITE_INDEX` | `1` lets search engines in, only together with `SITE_URL`. Without it every page and header says noindex |
| `SITE_EMAIL` | The address on the contact page. Without it the page points to the contact page of Sawari |
| `SITE_ADS` | `pub-...`, writes `ads.txt`. No advertisement is built in yet |

`node tools/check-site.mjs` checks links, titles, sizes and weight of the website after a build.
