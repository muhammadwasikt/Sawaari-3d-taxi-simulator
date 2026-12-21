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
        useCredentials: true,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'ads.txt',
          'robots.txt',
          'sitemap.xml',
          'llms.txt',
          'privacy.html',
          'terms.html',
          'about.html',
          'how-to-play.html',
          'features.html',
          'faq.html',
          'gameplay.html',
        ],
        manifest: {
          id: '/',
          name: 'Sawari — Global 3D Taxi Simulator',
          short_name: 'Sawari',
          description:
            'Realistic global 3D taxi-driving simulator with physics, traffic AI, visible damage, career progression, and offline play.',
          theme_color: '#0f1419',
          background_color: '#0f1419',
          display: 'standalone',
          orientation: 'landscape',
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
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm,json,glb,gltf}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/privacy\.html$/,
            /^\/terms\.html$/,
            /^\/about\.html$/,
            /^\/how-to-play\.html$/,
            /^\/features\.html$/,
            /^\/faq\.html$/,
            /^\/gameplay\.html$/,
            /^\/promo\.html$/,
            /^\/promo\/.*/,
            /^\/ads\.txt$/,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
            /^\/llms\.txt$/,
          ],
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
    },
  };
});
