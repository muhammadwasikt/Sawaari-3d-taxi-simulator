import './inbox.css';
import { firebaseBackend, type Backend } from './backend';
import { average, csv, filtered, nameOf, plainWords, type Filter, type Item } from './items';

/**
 * The messages of the feedback form, for the owner. The page holds no secret and decides nothing: without the right
 * account the store gives out nothing (firestore.rules). Messages come from strangers and are only ever set as text.
 */
const PAGE = 50;
const root = document.getElementById('inbox')!;
// scripts/check-inbox.mjs puts its own store here
const store: Backend = (globalThis as { __inboxBackend?: Backend }).__inboxBackend ?? firebaseBackend();

type Child = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let items: Item[] = [];
let account: string | null = null;
let hasMore = false;
let busy = false;
let note = '';
const filter: Filter = { category: '', rating: 0, text: '' };

const codeOf = (err: unknown): string => String((err as { code?: string })?.code ?? '');

const heading = el('h1', { textContent: 'Feedback' });
const status = el('p', { className: 'status' });
status.setAttribute('role', 'status');
const say = (words: string) => {
  note = words;
  status.textContent = words;
  status.hidden = !words;
};

const button = (label: string, act: () => unknown, className = '') => el('button', { type: 'button', textContent: label, className, onclick: () => void act() });

// ---- Not signed in
const enter = button('Sign in with Google', async () => {
  say('');
  enter.disabled = true;
  try {
    await store.signIn();
  } catch (err) {
    say(plainWords(codeOf(err), navigator.onLine));
  } finally {
    enter.disabled = false;
  }
}, 'main');

// ---- Signed in
const who = el('p', { className: 'who' });
const sums = el('p', { className: 'sums' });
const list = el('ul', { className: 'list' });
const more = button('Show more', () => load(true));
const choose = (label: string, options: [string, string][], change: (value: string) => void) => {
  const select = el('select', { onchange: () => { change(select.value); draw(); } }, ...options.map(([value, textContent]) => el('option', { value, textContent })));
  return el('label', {}, label, select);
};
const search = el('input', { type: 'search', placeholder: 'Words in the messages below', oninput: () => { filter.text = search.value; draw(); } });
const refresh = button('Refresh', () => load(false));
const save = button('Export CSV', () => {
  const link = el('a', { href: URL.createObjectURL(new Blob([csv(filtered(items, filter))], { type: 'text/csv;charset=utf-8' })), download: `feedback-${new Date().toISOString().slice(0, 10)}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
});
const tools = el('div', { className: 'tools' },
  choose('Kind', [['', 'All'], ['bug', 'Bug'], ['suggestion', 'Suggestion'], ['general', 'General']], (v) => (filter.category = v)),
  choose('Stars', [['0', 'Any'], ...[5, 4, 3, 2, 1].map((n): [string, string] => [String(n), String(n)])], (v) => (filter.rating = Number(v))),
  el('label', { className: 'wide' }, 'Search', search),
  refresh, save
);

const ask = el('dialog', {});
function confirmDelete(item: Item): void {
  const quote = el('p', { className: 'message', textContent: item.message });
  ask.replaceChildren(
    el('h2', { textContent: 'Delete this message?' }), quote, el('p', { textContent: 'It cannot be brought back.' }),
    el('div', { className: 'row' }, button('Keep it', () => ask.close(), 'main'), button('Delete', async () => {
      ask.close();
      try {
        await store.remove(item.id);
        items = items.filter((i) => i !== item);
        say('Deleted.');
        draw();
      } catch (err) {
        say(plainWords(codeOf(err), navigator.onLine));
      }
    }, 'danger'))
  );
  ask.showModal();
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function card(item: Item): HTMLLIElement {
  const stars = el('span', { className: 'stars', textContent: '★'.repeat(item.rating) + '☆'.repeat(Math.max(0, 5 - item.rating)) });
  stars.setAttribute('role', 'img');
  stars.setAttribute('aria-label', `${item.rating} of 5 stars`);
  return el('li', {},
    el('div', { className: 'head' }, stars, el('span', { className: 'kind', textContent: item.category || '-' }), el('time', { textContent: item.at ? when.format(item.at) : 'No time' })),
    el('p', { className: 'message', textContent: item.message }),
    el('div', { className: 'foot' }, el('span', { textContent: `${nameOf(item.cityId)}, ${nameOf(item.vehicleId)}` }), button('Delete', () => confirmDelete(item), 'quiet'))
  );
}

function draw(): void {
  if (account === null) {
    root.replaceChildren(heading, el('p', { textContent: 'Sign in to read the messages.' }), enter, status);
    return;
  }
  const shown = filtered(items, filter);
  const mean = average(shown);
  who.textContent = account;
  sums.textContent = busy && !items.length ? 'Loading' : `${shown.length} shown${hasMore ? ', there are more' : ''}${mean === null ? '' : `, ${mean.toFixed(1)} stars on average`}`;
  list.replaceChildren(...shown.map(card));
  more.hidden = !hasMore;
  more.disabled = refresh.disabled = busy;
  save.disabled = !shown.length;
  const empty = el('p', { className: 'empty', textContent: items.length ? 'No message fits these filters.' : 'No messages yet.' });
  empty.hidden = busy || shown.length > 0 || Boolean(note);
  if (!root.contains(list)) root.replaceChildren(el('div', { className: 'top' }, heading, el('div', { className: 'account' }, who, button('Sign out', () => store.signOut()))), sums, tools, status, list, el('div', { className: 'end' }), more, ask);
  root.querySelector('.end')!.replaceChildren(empty);
}

async function load(next: boolean): Promise<void> {
  if (busy) return;
  busy = true;
  say('');
  draw();
  const asked = account;
  try {
    const found = await store.page(PAGE, next);
    if (asked !== account) return;
    items = next ? [...items, ...found] : found;
    hasMore = found.length === PAGE;
  } catch (err) {
    const words = plainWords(codeOf(err), navigator.onLine);
    if (/permission-denied/.test(codeOf(err))) {
      items = [];
      hasMore = false;
      await store.signOut().catch(() => {});
      account = null;
    }
    say(words);
  } finally {
    busy = false;
    draw();
  }
}

store.returned().catch((err) => say(plainWords(codeOf(err), navigator.onLine)));
store.watch((now) => {
  if (now === account && root.contains(heading)) return;
  account = now;
  items = [];
  hasMore = false;
  if (now === null) draw();
  else void load(false);
});
