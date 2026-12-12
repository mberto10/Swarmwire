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
  private alarm?: NodeJS.Timeout | "custom";

  constructor(private readonly limits: Limits = SAVANT_LIMITS, private readonly now: () => number = Date.now, private readonly sleep?: (ms: number) => Promise<void>) {}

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

  /** Run `fn` when its turn has come and the limits allow it. Cancellation while queued costs no tokens.
   * Once started, even a failed request counts. */
  run<T>(tokens: number, fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    // NaN would pass every comparison and leave the count of tokens in flight NaN for good.
    if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < 0) return Promise.reject(new RangeError(`A request's size is a number of tokens, zero or more, not ${String(tokens)}.`));
    return new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted();
      const done = () => { this.inFlight -= tokens; this.next(); };
      const request = { tokens, start: () => {
        signal?.removeEventListener("abort", cancel);
        void (async () => fn())().then((value) => { done(); resolve(value); }, (e) => { done(); reject(e); });
      } };
      const cancel = () => {
        const index = this.queue.indexOf(request);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(signal?.reason);
        // Let all waiters sharing this signal leave before starting the new head.
        if (index === 0) queueMicrotask(() => this.next());
      };
      signal?.addEventListener("abort", cancel, { once: true });
      this.queue.push(request);
      this.next();
    });
  }

  /** Start requests from the front of the queue for as long as the first one fits. */
  private next(): void {
    for (let head; (head = this.queue[0]); ) {
      const wait = this.waitFor(head.tokens);
      if (wait === 0) { this.queue.shift(); this.inFlight += head.tokens; this.sent.push({ at: this.now(), tokens: head.tokens }); head.start(); continue; }
      if (wait > 0 && !this.alarm) {
        const wake = () => { this.alarm = undefined; this.next(); };
        if (this.sleep) { this.alarm = "custom"; void this.sleep(wait).then(wake); }
        else this.alarm = setTimeout(wake, wait);
      }
      return; // wait < 0: the request that ends calls next
    }
    // A cancelled or replaced head may have been the last request waiting on the minute limit.
    if (this.alarm && this.alarm !== "custom") {
      clearTimeout(this.alarm);
      this.alarm = undefined;
    }
  }
}
