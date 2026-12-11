// Savant's limits, as measured. They are on input tokens, and tokens read from the cache count in full:
//   - per minute: 5,000,000 documented. At 1M tokens a request, the fourth request inside a minute was refused.
//   - at once:    5,000,000 documented, but refusals began near 2,100,000 (eight requests of 350K tokens: refused;
//                 four: not). The default here is 2,000,000.
// The scheduler holds a request back until it fits under both, so a group of agents can call recall freely.
export interface Limits { perMinute: number; atOnce: number }
export const SAVANT_LIMITS: Limits = { perMinute: 4_500_000, atOnce: 2_000_000 };

export class Scheduler {
  private inFlight = 0;
  private sent: { at: number; tokens: number }[] = [];
  /** Requests that wait, in the order they came. Only the first may start, so a stream of small requests cannot keep a large one waiting for ever. */
  private queue: { tokens: number; start: () => void }[] = [];
  /** One timer at a time: it wakes the first in the queue. */
  private asleep = false;

  constructor(private readonly limits: Limits = SAVANT_LIMITS, private readonly now: () => number = Date.now, private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}

  private lastMinute(): number {
    const from = this.now() - 60_000;
    this.sent = this.sent.filter((s) => s.at > from);
    return this.sent.reduce((n, s) => n + s.tokens, 0);
  }

  /**
   * Milliseconds until the limits allow a request of this size; 0 when they allow it now, -1 when it has to wait
   * for another request to end. A request larger than a limit runs alone. Requests that already wait go first:
   * this does not count them.
   */
  waitFor(tokens: number): number {
    if (this.inFlight > 0 && this.inFlight + tokens > this.limits.atOnce) return -1;
    const used = this.lastMinute();
    if (used > 0 && used + tokens > this.limits.perMinute) return Math.max(1, this.sent[0]!.at + 60_000 - this.now());
    return 0;
  }

  /** Run `fn` when its turn has come and the limits allow it. Each call is one request: one that is sent again is run again. */
  run<T>(tokens: number, fn: () => Promise<T>): Promise<T> {
    // NaN would pass every comparison and leave the count of tokens in flight NaN for good.
    if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < 0) return Promise.reject(new RangeError(`A request's size is a number of tokens, zero or more, not ${String(tokens)}.`));
    return new Promise<T>((resolve, reject) => {
      const done = () => { this.inFlight -= tokens; this.next(); };
      this.queue.push({ tokens, start: () => { void (async () => fn())().then((value) => { done(); resolve(value); }, (e) => { done(); reject(e); }); } });
      this.next();
    });
  }

  /** Start requests from the front of the queue for as long as the first one fits. */
  private next(): void {
    for (let head; (head = this.queue[0]); ) {
      const wait = this.waitFor(head.tokens);
      if (wait === 0) { this.queue.shift(); this.inFlight += head.tokens; this.sent.push({ at: this.now(), tokens: head.tokens }); head.start(); continue; }
      if (wait > 0 && !this.asleep) { this.asleep = true; void this.sleep(wait).then(() => { this.asleep = false; this.next(); }); }
      return; // wait < 0: the request that ends calls next
    }
  }
}
