/** Telt lopende laadacties (texturen, 3D-modellen), zodat een opname kan wachten tot alles binnen is. */
let pending = 0;

export function track<T>(p: Promise<T>): Promise<T> {
  pending += 1;
  return p.finally(() => {
    pending -= 1;
  });
}

export const pendingLoads = () => pending;

/** Wacht tot er niets meer laadt (maximaal `timeoutMs`), plus een paar beelden voor de opbouw. */
export async function waitForIdle(timeoutMs = 8000, invalidate?: () => void): Promise<void> {
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
  const t0 = performance.now();
  for (let i = 0; i < 3; i += 1) {
    invalidate?.();
    await frame();
  }
  while (pending > 0 && performance.now() - t0 < timeoutMs) {
    invalidate?.();
    await new Promise((r) => setTimeout(r, 60));
  }
  for (let i = 0; i < 3; i += 1) {
    invalidate?.();
    await frame();
  }
}
