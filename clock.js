// Accumulate fractional ticks across display refreshes. Bound catch-up after stalls.
export class Clock {
  remainder = 0;
  advance(milliseconds) {
    this.remainder += Math.max(0, Math.min(100, milliseconds)) * 60;
    const ticks = Math.floor((this.remainder + 1e-7) / 1000);
    this.remainder -= ticks * 1000;
    return ticks;
  }
}
