declare module 'node-diff3' {
  export type Diff3Part = { ok: string[] } | { conflict: { a: string[]; aIndex: number; o: string[]; oIndex: number; b: string[]; bIndex: number } }
  export function diff3Merge(a: string[], original: string[], b: string[], options?: { excludeFalseConflicts?: boolean }): Diff3Part[]
}
