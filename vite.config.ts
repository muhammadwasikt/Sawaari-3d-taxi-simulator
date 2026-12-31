import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { adsTxt, renderSite, type SiteSettings } from './site/render';
import { renderClosed, renderHome } from './site/home';
import { renderLanding } from './site/landing';
import { FILM_FOLDERS, filmHeaders, headersFile, redirectsFile } from './site/cloudflare';
import { icon, iconFiles } from './site/icons';
import { HD_MODELS } from './src/config/hdModels';

function normalizeSiteUrl(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'https://example.com' || trimmed === 'http://example.com') {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function applySitePlaceholders(content: string, siteUrl: string, supportEmail: string): string {
  return content
    .replaceAll('__SAWARI_BASE__', siteUrl)
    .replaceAll('__SAWARI_EMAIL__', supportEmail);
}

/** Files in `public` that carry the address of the site or the e-mail address. */
const STATIC_TOKEN_FILES = ['robots.txt'];

/** The address of the site in all texts, the information pages from `site`, and ads.txt. */
/** Which build this is, for photographs of `?fps=1`; in the page, so that no other file changes with it. */
function commit(): string {
  const { VERCEL_GIT_COMMIT_SHA, WORKERS_CI_COMMIT_SHA } = process.env;
  try {
    return (VERCEL_GIT_COMMIT_SHA || WORKERS_CI_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim().slice(0, 7);
  } catch {
    return '-';
  }
}

/** Where the build goes, known once Vite has read its settings. */
let outDir = path.resolve(process.cwd(), 'dist');

function sitePagesPlugin(settings: SiteSettings, portal: string): Plugin {
  const { base, email } = settings;
  const mime: Record<string, string> = { '.html': 'text/html', '.xml': 'application/xml', '.txt': 'text/plain' };

  return {
    name: 'sawari-site-pages',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, path: page }) {
        // The owner's page: nothing that counts, advertises or loads the game
        if (page.endsWith('/inbox.html')) return html;
        const game = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.name === 'gameEngine');
        const physics = Object.values(bundle ?? {}).find((f) => f.fileName.endsWith('.wasm'));
        // Both start to arrive while the menu is being drawn
        const early = [
          game && `  <link rel="modulepreload" crossorigin href="/${game.fileName}" fetchpriority="low" />\n`,
          physics && `  <link rel="preload" as="fetch" crossorigin href="/${physics.fileName}" fetchpriority="low" />\n`,
        ].filter(Boolean).join('');
        const whole = html.replace('</head>', () => `${early}${portal ? '' : `  <meta name="build" content="${commit()}" />\n`}</head>`);
        return portal === 'crazygames' ? renderClosed(whole) : renderHome(whole, settings, portal);
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const [address, query = ''] = (req.url ?? '').split('?');
        const name = address.replace(/^\/+/, '');
        if (name === '') return void res.setHeader('Content-Type', 'text/html; charset=utf-8').end(renderLanding(settings));
        if (name === 'play' || name === 'play/') {
          req.url = `/index.html${query && `?${query}`}`;
          return next();
        }
        const file = path.resolve(server.config.publicDir, name);
        const own = iconFiles().find((f) => f.fileName === name);
        if (own) return void res.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : 'image/png').end(own.source);
        const text = renderSite(settings).get(name) ?? (STATIC_TOKEN_FILES.includes(name) ? applySitePlaceholders(fs.readFileSync(file, 'utf8'), base, email) : undefined);
        if (text === undefined) return next();
        res.setHeader('Content-Type', `${mime[path.extname(name)]}; charset=utf-8`);
        res.end(text);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        req.url = req.url?.replace(/^\/play\/?(?=$|\?)/, '/play.html');
        next();
      });
    },
    generateBundle() {
      for (const file of iconFiles()) this.emitFile({ type: 'asset', ...file });
      if (portal) return;
      for (const [fileName, source] of renderSite(settings)) this.emitFile({ type: 'asset', fileName, source });
    },
    writeBundle(_, bundle) {
      if (portal) return;
      // The game moves to /play, and the page that tells of it takes the root
      const font = (what: string) => Object.keys(bundle).find((f) => f.includes(`barlow-condensed-latin-${what}`));
      const at = (f?: string) => f && `/${f}`;
      fs.renameSync(path.join(outDir, 'index.html'), path.join(outDir, 'play.html'));
      fs.writeFileSync(path.join(outDir, 'index.html'), renderLanding(settings, { bold: at(font('700-normal')), heavy: at(font('800-italic')) }));
      for (const name of STATIC_TOKEN_FILES) {
        const target = path.join(outDir, name);
        fs.writeFileSync(target, applySitePlaceholders(fs.readFileSync(target, 'utf8'), base, email));
      }
      const host = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
      fs.writeFileSync(path.join(outDir, '_redirects'), redirectsFile(host));
      const films = FILM_FOLDERS.flatMap((dir) => fs.readdirSync(path.join(outDir, dir)).filter((f) => f.endsWith('.mp4')).map((f) => [dir + f, fs.statSync(path.join(outDir, dir, f)).size] as const));
      fs.writeFileSync(path.join(outDir, '_headers'), headersFile(host, Object.keys(bundle).map((f) => `/${f}`)) + filmHeaders(films));
      const ads = path.join(outDir, 'ads.txt');
      fs.writeFileSync(ads, adsTxt(settings.adsense, fs.readFileSync(ads, 'utf8')));
    },
  };
}

/**
 * The physics engine carries its program as text inside its code, 2.1 MB that the browser has to
 * read twice. In the build it is a file of its own, which arrives beside the code.
 */
function physicsFilePlugin(): Plugin {
  return {
    name: 'sawari-physics-file',
    apply: 'build',
    transform(code, id) {
      if (!/rapier3d-simd-compat\/rapier\.mjs$/.test(id.split('?')[0])) return null;
      const inside = /\w+\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(code);
      if (!inside) throw new Error('The physics engine is packed differently now: see physicsFilePlugin');
      const ref = this.emitFile({ type: 'asset', name: 'physics.wasm', source: Buffer.from(inside[1], 'base64') });
      return { code: code.replace(inside[0], () => `(yield (globalThis.sawariFetch||fetch)(import.meta.ROLLUP_FILE_URL_${ref}).then((r)=>{if(!r.ok)throw Error("physics "+r.status);return r.arrayBuffer()}))`), map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = normalizeSiteUrl(
    env.VITE_SITE_URL ||
      process.env.VITE_SITE_URL ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      process.env.VERCEL_URL ||
      // Cloudflare's builds know no address of the site
      (process.env.WORKERS_CI && 'https://www.playsawari.online')
  );
  const setting = (name: string) => (env[name] || process.env[name] || '').trim();
  const supportEmail = (env.VITE_SUPPORT_EMAIL || process.env.VITE_SUPPORT_EMAIL || 'wasikhatri4@gmail.com').trim();

  /** Name of the game portal the build is for; empty for the site. */
  const portal = mode === 'portal' ? setting('VITE_PORTAL_NAME') || 'itch.io' : '';

  /** Portals that allow no link and no request out of the game: src/config/paths.ts. */
  const closed = portal === 'crazygames';

  return {
    define: { __CLOSED__: String(closed) },
    plugins: [
      physicsFilePlugin(),
      // The form is not in the menu there, and its code is not in the folder either
      closed && { name: 'sawari-no-feedback', enforce: 'pre' as const, load: (id: string) => (/firebase\/feedbackService\.ts$/.test(id) ? 'export {};' : null) },
      // Shared by two pages, Vite's few lines for old browsers would be one more file for the game to wait for
      { name: 'sawari-inbox-alone', enforce: 'post' as const, transform: (code: string, id: string) => (id.endsWith('/inbox.html') ? { code: code.replace(/import ['"]vite\/modulepreload-polyfill['"];?/, ''), map: null } : null) },
      sitePagesPlugin({ base: siteUrl, email: supportEmail, adsense: setting('VITE_ADSENSE_CLIENT'), adSlot: setting('VITE_ADSENSE_ARTICLE_SLOT') }, portal),
      tailwindcss(),
      !portal && VitePWA({
        includeAssets: [
          'ads.txt',
          'robots.txt',
        ],
        manifest: {
          id: '/',
          name: 'Sawari: 3D Taxi Game',
          short_name: 'Sawari',
          description:
            'Drive a taxi through the real streets of New York, London, Tokyo and Cairo. Pick up passengers, follow the route, avoid the police, and spend your fares on nine vehicles, upgrades and paint. Works offline.',
          lang: 'en',
          categories: ['games', 'entertainment'],
          theme_color: '#0b0d11',
          background_color: '#0b0d11',
          display: 'standalone',
          display_override: ['fullscreen', 'standalone'],
          orientation: 'landscape',
          screenshots: (['wide', 'narrow'] as const).flatMap((form_factor) =>
            [
              ['drive', 'Follow the route through London'],
              ['inside', 'Drive from the driver\'s seat in Tokyo'],
              ['garage', 'Choose, upgrade and paint your taxi'],
              ['cities', 'Four cities with real street maps'],
            ].map(([name, label]) => ({
              src: `/assets/ui/screens/${name}.webp`,
              sizes: '1280x720',
              type: 'image/webp',
              form_factor,
              label,
            }))
          ),
          // `id` keeps its name, so that an installed game stays the same one
          start_url: '/play',
          scope: '/',
          prefer_related_applications: false,
          related_applications: [
            {
              platform: 'webapp',
              url: '/manifest.webmanifest',
            },
          ],
          icons: [
            {
              src: icon('medium'),
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: icon('large'),
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: icon('maskable'),
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        // Written by hand (src/pwa/sw.js); the plugin only fills in the list of files
        strategies: 'injectManifest',
        srcDir: 'src/pwa',
        filename: 'sw.js',
        injectRegister: false,
        injectManifest: {
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          // Size and hash of every file, so that the worker never keeps half of one
          manifestTransforms: [
            async (entries) => ({
              manifest: entries.map((entry) => {
                const body = fs.readFileSync(path.join(outDir, entry.url));
                return { ...entry, whole: `${body.length}:${createHash('sha256').update(body).digest('hex')}` };
              }),
              warnings: [],
            }),
          ],
          // Only names with a hash in them never change. By default everything under assets/ counts as such,
          // and a returning player would keep the models of the last version with the code of the new one.
          dontCacheBustURLsMatching: /-[\w-]{8}\.(?:js|css|woff2?|wasm)$/,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2,wasm,json,glb,gltf}'],
          // Feedback code loads on demand; most players never need it.
          globIgnores: ['*.{ico,png,svg}', 'assets/feedback/**', 'inbox.html', 'assets/inbox-*', 'assets/{draco,basis}_*', 'assets/site/**', 'assets/people/{man,woman}_*.glb', 'assets/people/{medic,medic_b,officer}.glb', ...[...HD_MODELS].map((body) => `assets/models/${body}.glb`), 'assets/models/*_light.glb', 'assets/cities/{london,tokyo,cairo}*.json', 'assets/cities/seen/{london,tokyo,cairo}*.json'],
        },
        devOptions: {
          enabled: true,
          suppressWarnings: true,
          type: 'module',
        },
      }),
    ],
    build: {
      target: 'esnext',
      rollupOptions: {
        // Portals get the game alone
        input: portal ? 'index.html' : { index: 'index.html', inbox: 'inbox.html' },
        output: {
          chunkFileNames: (chunk) => {
            const from = (pattern: RegExp) => chunk.moduleIds.some((id) => pattern.test(id));
            if (from(/node_modules\/(@?firebase|@grpc)\//)) return 'assets/feedback/[name]-[hash].js';
            return 'assets/[name]-[hash].js';
          },
        },
      },
    },
  };
});
