/**
 * Values the panel needs from the data layer without pulling Dexie into the content script.
 * The database itself only ever opens in the background worker.
 */
export const FOLDER_COLORS = [
  '#f97316',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#64748b',
] as const;

export class FolderLimitError extends Error {
  constructor(public readonly limit: number) {
    super(`Folder limit reached (${limit})`);
    this.name = 'FolderLimitError';
  }
}
