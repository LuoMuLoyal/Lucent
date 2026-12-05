/**
 * Ambient declaration for the `bun:test` module.
 *
 * LightRAG's own test files import from `bun:test` because upstream runs them
 * with Bun. Those files are vendored verbatim for fidelity, but this site has
 * no Bun runtime and does not run them, so the tests are type-checkable at best
 * and never executed here.
 *
 * Declaring the surface the tests actually use keeps `tsc` quiet without
 * pretending the suite runs: `describe`/`it`/`expect`/hooks are used, and `mock`
 * appears in a few module-level stubs. If someone adds a new import from
 * `bun:test`, the type checker will say so instead of silently accepting it.
 */
declare module 'bun:test' {
  export interface Matchers {
    toBe(expected: unknown): void
    toEqual(expected: unknown): void
    toBeDefined(): void
    toBeUndefined(): void
    toBeNull(): void
    toBeTruthy(): void
    toBeFalsy(): void
    toContain(expected: unknown): void
    toHaveLength(expected: number): void
    toHaveBeenCalled(): void
    toHaveBeenCalledTimes(times: number): void
    toHaveBeenCalledWith(...args: unknown[]): void
    toThrow(expected?: unknown): void
    toMatch(expected: unknown): void
    toBeGreaterThan(expected: number): void
    toBeGreaterThanOrEqual(expected: number): void
    toBeLessThan(expected: number): void
    toBeLessThanOrEqual(expected: number): void
    toBeInTheDocument(): void
    toHaveAttribute(name: string, value?: string): void
    toHaveTextContent(text: string | RegExp): void
    not: Matchers
  }

  export function describe(name: string, fn: () => void): void
  export function it(name: string, fn: () => void | Promise<void>, timeout?: number): void
  export function test(name: string, fn: () => void | Promise<void>, timeout?: number): void
  export function beforeEach(fn: () => void | Promise<void>): void
  export function afterEach(fn: () => void | Promise<void>): void
  export function beforeAll(fn: () => void | Promise<void>): void
  export function afterAll(fn: () => void | Promise<void>): void
  export function expect(actual: unknown): Matchers
  export function mock<T extends (...args: never[]) => unknown>(fn: T): T & {
    mockRestore(): void
    mockImplementation(next: T): void
    mockImplementationOnce(next: T): void
    mockClear(): void
    mockReset(): void
    mock: { calls: unknown[][]; results: unknown[] }
  }
}
