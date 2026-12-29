export const UNSAFE_PATH_REASON: string
export const PATH_CONFLICT_REASON: string
export function hasUnsafeChars(path: string): boolean
export function printablePath(path: string): string
export function fileFolderConflicts(paths: string[]): Set<string>
