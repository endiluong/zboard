/** The core is typed without a DOM and without Node; both have these. */
export const clock = globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(timer: unknown): void };
