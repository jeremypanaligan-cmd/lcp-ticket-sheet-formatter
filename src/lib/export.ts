import { COLUMNS } from './defaults';
import type { TicketRow } from './types';

export function rowsToMatrix(rows: TicketRow[]): string[][] {
  return rows.map((row) => COLUMNS.map((column) => row[column.key] ?? ''));
}

function tsvField(value: string): string {
  if (/[\t\r\n"]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function toTsv(matrix: string[][]): string {
  return matrix.map((row) => row.map(tsvField).join('\t')).join('\r\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy method.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
