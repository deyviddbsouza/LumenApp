/**
 * Minimal typings for Bun's built-in test runner, so `tsc --noEmit`
 * type-checks the tests without adding @types/bun as a dependency.
 */
declare module 'bun:test' {
  export function describe(name: string, fn: () => void): void;
  export function test(
    name: string,
    fn: () => void | Promise<void>
  ): void;
  export const it: typeof test;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function expect(actual: unknown): any;
}
