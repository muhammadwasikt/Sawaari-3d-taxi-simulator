import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { adsTxt, renderSite, type SiteSettings } from './site/render';
import { renderHome } from './site/home';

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
function sitePagesPlugin(settings: SiteSettings): Plugin {
  let outDir = path.resolve(process.cwd(), 'dist');
  const { base, email } = settings;
  const mime: Record<string, string> = { '.html': 'text/html', '.xml': 'application/xml', '.txt': 'text/plain' };

  return {
    name: 'sawari-site-pages',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const game = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.name === 'gameEngine');
        // The game's code starts to arrive while the menu is being drawn
        const early = game ? `<link rel="modulepreload" crossorigin href="/${game.fileName}" fetchpriority="low" />\n</head>` : '</head>';
        return renderHome(html, settings).replace('</head>', () => early);
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        const file = path.resolve(server.config.publicDir, name);
        const text = renderSite(settings).get(name) ?? (STATIC_TOKEN_FILES.includes(name) ? applySitePlaceholders(fs.readFileSync(file, 'utf8'), base, email) : undefined);
        if (text === undefined) return next();
        res.setHeader('Content-Type', `${mime[path.extname(name)]}; charset=utf-8`);
        res.end(text);
      });
    },
    generateBundle() {
      for (const [fileName, source] of renderSite(settings)) this.emitFile({ type: 'asset', fileName, source });
    },
    writeBundle() {
      for (const name of STATIC_TOKEN_FILES) {
        const target = path.join(outDir, name);
        fs.writeFileSync(target, applySitePlaceholders(fs.readFileSync(target, 'utf8'), base, email));
      }
      const ads = path.join(outDir, 'ads.txt');
      fs.writeFileSync(ads, adsTxt(settings.adsense, fs.readFileSync(ads, 'utf8')));
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = normalizeSiteUrl(
    env.VITE_SITE_URL ||
      process.env.VITE_SITE_URL ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      process.env.VERCEL_URL
  );
  const setting = (name: string) => (env[name] || process.env[name] || '').trim();
  const supportEmail = (env.VITE_SUPPORT_EMAIL || process.env.VITE_SUPPORT_EMAIL || 'wasikhatri4@gmail.com').trim();

  return {
    plugins: [
      sitePagesPlugin({ base: siteUrl, email: supportEmail, adsense: setting('VITE_ADSENSE_CLIENT'), adSlot: setting('VITE_ADSENSE_ARTICLE_SLOT') }),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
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
          start_url: '/',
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
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          // Only names with a hash in them never change. By default everything under assets/ counts as such,
          // and a returning player would keep the models of the last version with the code of the new one.
          dontCacheBustURLsMatching: /-[\w-]{8}\.(?:js|css|woff2?|wasm)$/,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2,wasm,json,glb,gltf}'],
          // Feedback code loads on demand; most players never need it.
          globIgnores: ['assets/feedback/**', 'assets/{draco,basis}_*', 'assets/site/**', 'assets/cities/{london,tokyo,cairo}*.json'],
          runtimeCaching: [
            {
              // Pictures of the guides, once they have been looked at
              urlPattern: /\/assets\/site\//,
              handler: 'CacheFirst',
              options: { cacheName: 'sawari-guide-pictures', expiration: { maxEntries: 30 } },
            },
            {
              urlPattern: /\/assets\/feedback\//,
              handler: 'CacheFirst',
              options: { cacheName: 'sawari-on-demand-code', expiration: { maxEntries: 60 } },
            },
          ],
          navigateFallback: '/index.html',
          // Only the game itself may fall back to the app shell; unknown URLs must reach the server's 404.
          navigateFallbackAllowlist: [/^\/(index\.html)?(\?.*)?$/],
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
