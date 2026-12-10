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
  private waiting: (() => void)[] = [];

  constructor(private readonly limits: Limits = SAVANT_LIMITS, private readonly now: () => number = Date.now, private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}

  private lastMinute(): number {
    const from = this.now() - 60_000;
    this.sent = this.sent.filter((s) => s.at > from);
    return this.sent.reduce((n, s) => n + s.tokens, 0);
  }

  /** Milliseconds until a request of this size may start; 0 when it may start now. A request larger than a limit runs alone. */
  waitFor(tokens: number): number {
    if (this.inFlight > 0 && this.inFlight + tokens > this.limits.atOnce) return -1; // until another request ends
    const used = this.lastMinute();
    if (used > 0 && used + tokens > this.limits.perMinute) return Math.max(1, this.sent[0]!.at + 60_000 - this.now());
    return 0;
  }

  async run<T>(tokens: number, fn: () => Promise<T>): Promise<T> {
    for (;;) {
      const wait = this.waitFor(tokens);
      if (wait === 0) break;
      if (wait < 0) await new Promise<void>((r) => this.waiting.push(r));
      else await this.sleep(wait);
    }
    this.inFlight += tokens;
    this.sent.push({ at: this.now(), tokens });
    try { return await fn(); }
    finally { this.inFlight -= tokens; for (const w of this.waiting.splice(0)) w(); }
  }
}
