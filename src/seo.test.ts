import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homeCanonicalUrl } from './seo';

const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as {
  redirects: { source: string; destination: string; permanent: boolean }[];
  rewrites?: unknown[];
};

test('home canonical is always the site root', () => {
  assert.equal(homeCanonicalUrl('https://example.org/', 'http://localhost:3000'), 'https://example.org/');
  assert.equal(homeCanonicalUrl('', 'https://preview.example.org'), 'https://preview.example.org/');
  assert.equal(homeCanonicalUrl('not-a-url', 'https://a.example'), 'https://a.example/');
});

test('unknown paths are not rewritten to the game', () => {
  assert.equal(vercel.rewrites, undefined);
  assert.ok(fs.existsSync('public/404.html'));
  assert.match(fs.readFileSync('public/404.html', 'utf8'), /name="robots" content="noindex"/);
});

test('every extensionless content page redirects to its html file', () => {
  const pages = fs
    .readdirSync('public')
    .filter((f) => f.endsWith('.html') && f !== '404.html')
    .map((f) => f.replace('.html', ''));
  const group = /^\/:page\(([^)]*)\)$/.exec(vercel.redirects[0].source)?.[1].split('|') ?? [];
  assert.deepEqual([...group].sort(), pages.sort());
  assert.equal(vercel.redirects[0].destination, '/:page.html');
});
