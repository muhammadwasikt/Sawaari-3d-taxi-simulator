import type { TextKey } from './strings';

/** How much a message matters: 3 people and money, 2 what the player should do differently, 1 the rest. */
export function weightOf(key: TextKey): number {
  if (/^(hitPerson|ambulanceToo|fined|ruleFined|policeAlerted|fineHigher|rideOffAccident|rickshawStays)$/.test(key)) return 3;
  if (/^(rule|heyYou|doorBlocked|fuelLow|evaded|rescued)/.test(key)) return 2;
  return 1;
}

interface Notice {
  message: string;
  weight: number;
  ms: number;
}

const MOST = 3;
/** So long a message stays at least before a more important one takes its place, and when others wait. */
const LEAST_MS = 1900;

/** Messages take turns in one place, the most important first. */
export class Notices {
  private waiting: Notice[] = [];
  private now: (Notice & { since: number }) | null = null;
  private timer = 0;

  constructor(private show: (message: string) => void) {}

  get message(): string {
    return this.now?.message ?? '';
  }

  add(message: string, weight = 1, ms = 3200): void {
    if (this.now?.message === message) {
      this.now.since = performance.now();
      return this.plan();
    }
    this.waiting = this.waiting.filter((n) => n.message !== message);
    const notice = { message, weight, ms };
    // What the player has just done himself is answered at once
    if (!this.now || weight > this.now.weight || (weight === 1 && this.now.weight === 1)) return this.put(notice);
    this.waiting.push(notice);
    this.waiting.sort((a, b) => b.weight - a.weight);
    this.waiting.length = Math.min(MOST, this.waiting.length);
    this.plan();
  }

  private put(notice: Notice): void {
    this.now = { ...notice, since: performance.now() };
    this.show(notice.message);
    this.plan();
  }

  private plan(): void {
    clearTimeout(this.timer);
    if (!this.now) return;
    const stays = this.waiting.length > 0 ? Math.min(this.now.ms, Math.max(LEAST_MS, this.now.ms * 0.75)) : this.now.ms;
    this.timer = window.setTimeout(() => this.next(), Math.max(0, stays - (performance.now() - this.now.since)));
  }

  private next(): void {
    this.now = null;
    const notice = this.waiting.shift();
    if (notice) this.put(notice);
    else this.show('');
  }
}
