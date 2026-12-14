// Small timing helpers for retries and randomized human-like sending windows.
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomIntBetween(min: number, max: number): number {
  const low = Math.ceil(min);
  const high = Math.floor(max);
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

export function computeNextSendTimestamp(minMinutes: number, maxMinutes: number): Date {
  const delayMinutes = randomIntBetween(minMinutes, maxMinutes);
  return new Date(Date.now() + delayMinutes * 60_000);
}
