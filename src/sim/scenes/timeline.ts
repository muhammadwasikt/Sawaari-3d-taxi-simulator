export interface Step<N extends string> {
  name: N;
  /** Fixed length, or the longest a step that ends by itself may take. */
  seconds: number;
  /** Ends the step early, for example when a walk has arrived. */
  until?: () => boolean;
}

/**
 * Plays named steps one after another. Every step is entered exactly once, in order,
 * also when the rest is skipped, so whatever hangs on a step can never be lost.
 */
export class Timeline<N extends string> {
  private index = -1;
  private time = 0;

  constructor(
    private steps: readonly Step<N>[],
    private onEnter: (name: N) => void = () => {}
  ) {}

  get done(): boolean {
    return this.index >= this.steps.length;
  }

  get step(): N | null {
    return this.steps[Math.max(0, this.index)]?.name ?? null;
  }

  /** Progress of the current step from 0 to 1. */
  get k(): number {
    const step = this.steps[this.index];
    return step ? Math.min(1, this.time / Math.max(1e-6, step.seconds)) : 1;
  }

  /** The same with a soft start and end. */
  get ease(): number {
    const { k } = this;
    return k * k * (3 - 2 * k);
  }

  is(...names: N[]): boolean {
    return !this.done && names.includes(this.step as N);
  }

  /** True once the timeline has gone past the named step. */
  past(name: N): boolean {
    return this.index > this.steps.findIndex((s) => s.name === name);
  }

  update(dt: number): void {
    if (this.done) return;
    if (this.index < 0) this.next();
    this.time += dt;
    while (!this.done) {
      const step = this.steps[this.index];
      if (this.time < step.seconds && !step.until?.()) return;
      const left = step.until ? 0 : this.time - step.seconds;
      this.next();
      this.time = left;
    }
  }

  skip(): void {
    while (!this.done) this.next();
  }

  /** Leaves out everything up to the named step. */
  skipTo(name: N): void {
    const to = this.steps.findIndex((s) => s.name === name);
    while (this.index < to) this.next();
  }

  private next(): void {
    this.index++;
    this.time = 0;
    const step = this.steps[this.index];
    if (step) this.onEnter(step.name);
  }
}
