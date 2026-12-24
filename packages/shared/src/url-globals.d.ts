// packages/shared runs in browsers and in Node, which both have the WHATWG
// URL class, but its tsconfig loads neither the DOM nor the Node types. This
// declares only the part job-match.ts (and its test) uses. Nothing imports
// it: the apps get URL from their own lib (DOM, or @types/node).
interface URLSearchParams {
  get(name: string): string | null;
  append(name: string, value: string): void;
  delete(name: string): void;
  keys(): IterableIterator<string>;
  [Symbol.iterator](): IterableIterator<[string, string]>;
}

interface URL {
  hash: string;
  readonly host: string;
  readonly hostname: string;
  readonly pathname: string;
  readonly port: string;
  readonly protocol: string;
  readonly searchParams: URLSearchParams;
  toString(): string;
}

declare var URL: { new (url: string, base?: string): URL; prototype: URL };
