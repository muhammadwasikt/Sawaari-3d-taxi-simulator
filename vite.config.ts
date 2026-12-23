import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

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

const STATIC_TOKEN_FILES = [
  'about.html',
  'how-to-play.html',
  'features.html',
  'faq.html',
  'gameplay.html',
  'privacy.html',
  'terms.html',
  'promo.html',
  '404.html',
  'sitemap.xml',
  'robots.txt',
  'llms.txt',
];

function sawariDomainSeoPlugin(siteUrl: string, supportEmail: string): Plugin {
  let outDir = path.resolve(process.cwd(), 'dist');

  return {
    name: 'sawari-domain-seo-plugin',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html) {
      return applySitePlaceholders(html, siteUrl, supportEmail);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanPath = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        if (!STATIC_TOKEN_FILES.includes(cleanPath)) {
          next();
          return;
        }
        const filePath = path.resolve(server.config.publicDir, cleanPath);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        const raw = fs.readFileSync(filePath, 'utf8');
        const transformed = applySitePlaceholders(raw, siteUrl, supportEmail);
        const ext = path.extname(cleanPath);
        const mime =
          ext === '.html'
            ? 'text/html; charset=utf-8'
            : ext === '.xml'
              ? 'application/xml; charset=utf-8'
              : 'text/plain; charset=utf-8';
        res.setHeader('Content-Type', mime);
        res.end(transformed);
      });
    },
    closeBundle() {
      for (const fileName of STATIC_TOKEN_FILES) {
        const target = path.join(outDir, fileName);
        if (!fs.existsSync(target)) continue;
        const raw = fs.readFileSync(target, 'utf8');
        const transformed = applySitePlaceholders(raw, siteUrl, supportEmail);
        if (transformed !== raw) {
          fs.writeFileSync(target, transformed, 'utf8');
        }
      }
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
  const supportEmail = (env.VITE_SUPPORT_EMAIL || process.env.VITE_SUPPORT_EMAIL || 'wasikhatri4@gmail.com').trim();

  return {
    plugins: [
      sawariDomainSeoPlugin(siteUrl, supportEmail),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'ads.txt',
          'robots.txt',
          'sitemap.xml',
          'llms.txt',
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
          // Headset and feedback code loads on demand; most players never need it.
          globIgnores: ['assets/xr/**', 'assets/feedback/**', 'assets/{draco,basis}_*', 'promo.html', 'assets/cities/{london,tokyo,cairo}*.json'],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/(xr|feedback)\//,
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
            if (from(/node_modules\/(xrblocks|@pmndrs|lit|@lit|lit-html|lit-element|yoga-layout)\/|three\.(webgpu|tsl)/)) {
              return 'assets/xr/[name]-[hash].js';
            }
            return 'assets/[name]-[hash].js';
          },
        },
      },
    },
  };
});
