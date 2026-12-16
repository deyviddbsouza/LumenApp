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
  export function beforeAll(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function afterAll(fn: () => void | Promise<void>): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function expect(actual: unknown, message?: string): any;
  export const mock: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fn?: (...args: any[]) => any): any;
    module: (path: string, factory: () => Record<string, unknown>) => void;
  };
}
