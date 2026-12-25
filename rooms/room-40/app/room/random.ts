export function randomStream(seed: number) {
  return (low = 0, high = 1) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return low + (high - low) * (seed / 4294967296);
  };
}
