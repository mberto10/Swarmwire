// Equal-tailed Clopper-Pearson interval for a binomial proportion. Invert the
// two tail tests directly. The replay has a few dozen events, so the binomial
// terms are inexpensive to sum without a statistics dependency.
export function interval95(hits: number, total: number): [number, number] | null {
  if (!Number.isSafeInteger(hits) || !Number.isSafeInteger(total) || hits < 0 || hits > total) throw new RangeError("Invalid discovery count");
  if (total === 0) return null;
  function invert(k: number, target: number) {
    let lo = 0, hi = 1;
    for (let step = 0; step < 55; step++) {
      const p = (lo + hi) / 2;
      let cdf = 0, choose = 1;
      for (let i = 0; i <= k; i++) {
        cdf += choose * p ** i * (1 - p) ** (total - i);
        choose *= (total - i) / (i + 1);
      }
      if (cdf > target) lo = p;
      else hi = p;
    }
    return (lo + hi) / 2;
  }
  return [hits === 0 ? 0 : invert(hits - 1, 0.975), hits === total ? 1 : invert(hits, 0.025)];
}
