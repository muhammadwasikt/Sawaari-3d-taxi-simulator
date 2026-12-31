/** The settings of the host in vercel.json, said once more for a Cloudflare Worker with static files: `_redirects` and `_headers`. */
export interface HostSettings {
  headers: { source: string; headers: { key: string; value: string }[] }[];
  rewrites: { source: string; destination: string }[];
  redirects: { source: string; destination: string; permanent: boolean }[];
}

/** One line for every address: a group of names like `(a|b)` is not known there. */
function spelledOut(source: string, destination = ''): [string, string][] {
  const group = /(:\w+)?\(([\w|-]+)\)/.exec(source);
  if (!group) return [[source.replace('(.*)', '*'), destination]];
  return group[2].split('|').flatMap((name) => spelledOut(source.replace(group[0], () => name), group[1] ? destination.replace(group[1], () => name) : destination));
}

export function redirectsFile({ redirects, rewrites }: HostSettings): string {
  const lines = [
    ...redirects.flatMap((r) => spelledOut(r.source, r.destination).map(([from, to]) => `${from} ${to} ${r.permanent ? 308 : 307}`)),
    // Files keep their whole names (html_handling in wrangler.jsonc), so that the start page has to be named too
    ...[{ source: '/', destination: '/index.html' }, ...rewrites].flatMap((r) => spelledOut(r.source, r.destination).map(([from, to]) => `${from} ${to} 200`)),
  ];
  return `${lines.join('\n')}\n`;
}

/** Tells site/worker.ts how long a film is: the static files do not say so when asked with HEAD. It never leaves the Worker. */
export const SIZE_HEADER = 'X-File-Size';
/** The folders of the films it serves, as in `run_worker_first` of wrangler.jsonc. */
export const FILM_FOLDERS = ['/promo/', '/assets/site/'];

/** `sizes`: address and bytes of every film. */
export const filmHeaders = (sizes: readonly (readonly [string, number])[]): string => sizes.map(([path, bytes]) => `\n${path}\n  ${SIZE_HEADER}: ${bytes}\n`).join('');

/** A name with a hash in it: such a file never changes. */
const HASHED = /-[\w-]{8}\.\w+$/;

/**
 * Where several rules fit an address the last one counts in vercel.json; there all of them would be joined, so each takes
 * the earlier ones off. A rule for a folder also holds for what is missing in it, and "not found" must not be kept for a
 * year: what never changes is named file by file. `files` are the addresses in the build.
 */
export function headersFile({ headers }: HostSettings, files: readonly string[]): string {
  const rules = headers.flatMap((rule) =>
    spelledOut(rule.source).flatMap(([path]) => {
      const forever = path.endsWith('*') && rule.headers.some((h) => h.value.includes('immutable'));
      const paths = forever ? files.filter((f) => f.startsWith(path.slice(0, -1)) && HASHED.test(f)) : [path];
      return paths.map((p) => ({ path: p, set: rule.headers }));
    })
  );
  return `${rules.map(({ path, set }) => [path, ...set.flatMap(({ key, value }) => [`  ! ${key}`, `  ${key}: ${value}`])].join('\n')).join('\n\n')}\n`;
}
