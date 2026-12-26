import { COLUMNS, DEFAULT_MAPPINGS } from './defaults';
import type { MappingEntry, TicketRow } from './types';

const PREFIX = 'lcp-formatter:v1:';
// Bump this when the default node-to-area list changes so saved mappings get the new defaults.
const MAPPINGS_VERSION = 4;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage can be full or blocked. The app keeps working in memory.
  }
}

export function loadRows(key: 'rows' | 'napRows' = 'rows'): TicketRow[] {
  const raw = readJson<unknown>(PREFIX + key, []);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const source = item as Record<string, unknown>;
    const id = typeof source.id === 'string' && source.id ? source.id : null;
    if (!id) return [];
    const row = { id } as TicketRow;
    for (const column of COLUMNS) {
      const value = source[column.key];
      row[column.key] = typeof value === 'string' ? value : '';
    }
    // Older saved rows had two columns, "backbone" and "oltCause". Merge them into one column.
    const oldCause = source.oltCause;
    if (typeof oldCause === 'string' && oldCause.trim() !== '') row.backbone = oldCause;
    return [row];
  });
}

export function saveRows(rows: TicketRow[], key: 'rows' | 'napRows' = 'rows'): void {
  writeJson(key, rows);
}

// Incremental NAP ticket number per date, starting at 1 (written as 0000001).
export function nextNapSequence(isoDate: string): number {
  const stored = readJson<unknown>('nap-sequence', {});
  const map: Record<string, number> = {};
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) map[key] = Math.floor(value);
    }
  }
  const next = (map[isoDate] ?? 0) + 1;
  map[isoDate] = next;
  writeJson('nap-sequence', map);
  return next;
}

function readStoredMappings(): MappingEntry[] | null {
  const raw = readJson<unknown>(PREFIX + 'mappings', null);
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const source = item as Record<string, unknown>;
    if (typeof source.id !== 'string' || typeof source.prefix !== 'string' || typeof source.area !== 'string') return [];
    const province = typeof source.province === 'string' ? source.province : '';
    return [{ id: source.id, prefix: source.prefix, province, area: source.area }];
  });
}

function cloneDefaults(): MappingEntry[] {
  return DEFAULT_MAPPINGS.map((entry) => ({ ...entry }));
}

export function loadMappings(): MappingEntry[] {
  const stored = readStoredMappings();
  if (stored === null) return cloneDefaults();
  if (readJson<number>(PREFIX + 'mappings-version', 1) >= MAPPINGS_VERSION) return stored;

  // Old saved mappings: keep the user's own entries and refresh the defaults with the new list.
  const defaultPrefixes = new Set(DEFAULT_MAPPINGS.map((entry) => entry.prefix.trim().toUpperCase()));
  const custom = stored.filter((entry) => {
    const key = entry.prefix.trim().toUpperCase();
    return key.length > 0 && !defaultPrefixes.has(key);
  });
  const merged = [...cloneDefaults(), ...custom];
  writeJson('mappings', merged);
  writeJson('mappings-version', MAPPINGS_VERSION);
  return merged;
}

export function loadShortcuts(): boolean {
  return readJson<boolean>('shortcuts', false) === true;
}

export function saveShortcuts(enabled: boolean): void {
  writeJson('shortcuts', enabled);
}

export function saveMappings(mappings: MappingEntry[]): void {
  writeJson('mappings', mappings);
  writeJson('mappings-version', MAPPINGS_VERSION);
}
