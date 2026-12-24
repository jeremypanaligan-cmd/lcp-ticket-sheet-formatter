// PROVINCE column format: uppercase, every space becomes "_", MOUNTAIN PROVINCE becomes MT_PROVINCE.
export function formatProvinceColumn(value: string): string {
  const normalized = value.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!normalized) return '';
  const underscored = normalized.replace(/\s+/g, '_');
  return underscored === 'MOUNTAIN_PROVINCE' ? 'MT_PROVINCE' : underscored;
}

export function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatInt(value: number): string {
  return value.toLocaleString('en-US');
}

export function parseCount(value: string): number | null {
  const cleaned = value.replace(/[,\s]/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatAverage(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}
