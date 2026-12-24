import { formatProvinceColumn, makeId } from './format';
import { parseDateTimeValue } from './parser';
import type { MappingEntry, TicketRow } from './types';

export interface ImageTableResult {
  rows: TicketRow[];
  warnings: string[];
}

// Letters that OCR often reads instead of digits.
const DIGIT_CONFUSIONS: Record<string, string> = {
  O: '0', o: '0', Q: '0', D: '0', C: '0',
  I: '1', l: '1', '|': '1', '!': '1', T: '1',
  Z: '2', z: '2',
  a: '4', A: '4', '¢': '4', '<': '4',
  S: '5', s: '5',
  G: '6', b: '6',
  '?': '7', '>': '7',
  B: '8',
};

function asDigit(char: string): string {
  if (char >= '0' && char <= '9') return char;
  return DIGIT_CONFUSIONS[char] ?? '';
}

function parseCountToken(token: string): { value: string; repaired: boolean } | null {
  if (/^\d{1,4}$/.test(token)) return { value: token, repaired: false };
  if (token.length === 0 || token.length > 4) return null;
  let out = '';
  for (const char of token) {
    const digit = asDigit(char);
    if (!digit) return null;
    out += digit;
  }
  return out ? { value: out, repaired: true } : null;
}

function digitLikeCost(a: string, b: string): number {
  if (a === b) return 0;
  const da = asDigit(a);
  const db = asDigit(b);
  if (da && db && da === db) return 0.4;
  return 1;
}

// Find the closest mapping prefix for an OCR-read node code (for example "GPNOO1" -> "GPN001").
function repairNode(raw: string, mappings: MappingEntry[]): string {
  const token = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!token) return '';
  let best = '';
  let bestScore = Number.POSITIVE_INFINITY;
  let secondScore = Number.POSITIVE_INFINITY;

  for (const entry of mappings) {
    const key = entry.prefix.trim().toUpperCase().replace(/\s+/g, '');
    if (!key || Math.abs(key.length - token.length) > 1) continue;
    // Simple alignment: allow one insertion or deletion, plus letter/digit substitutions.
    const rowsCount = token.length + 1;
    const colsCount = key.length + 1;
    const costs = Array.from({ length: rowsCount }, () => new Array<number>(colsCount).fill(0));
    for (let i = 0; i < rowsCount; i += 1) costs[i][0] = i;
    for (let j = 0; j < colsCount; j += 1) costs[0][j] = j;
    for (let i = 1; i < rowsCount; i += 1) {
      for (let j = 1; j < colsCount; j += 1) {
        const substitution = digitLikeCost(token[i - 1], key[j - 1]);
        costs[i][j] = Math.min(costs[i - 1][j] + 1, costs[i][j - 1] + 1, costs[i - 1][j - 1] + substitution);
      }
    }
    const score = costs[token.length][key.length];
    if (score < bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = key;
    } else if (score < secondScore) {
      secondScore = score;
    }
  }
  if (best && bestScore <= 1.5 && secondScore - bestScore >= 0.4) return best;
  return '';
}

function locationForPrefix(prefix: string, mappings: MappingEntry[]): { area: string; province: string } {
  if (!prefix) return { area: '', province: '' };
  const entries = mappings
    .map((entry) => ({
      key: entry.prefix.trim().toUpperCase().replace(/\s+/g, ''),
      area: entry.area.trim().replace(/\s+/g, ' ').toUpperCase(),
      province: (entry.province ?? '').trim().replace(/\s+/g, ' ').toUpperCase(),
    }))
    .filter((entry) => entry.key.length > 0 && entry.area.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  const hit = entries.find((entry) => prefix === entry.key || prefix.startsWith(entry.key));
  return hit ? { area: hit.area, province: hit.province } : { area: '', province: '' };
}

function normalizePort(raw: string): string {
  const cleaned = raw
    .replace(/[|]/g, '')
    .replace(/[OoQ]/g, '0')
    .replace(/[Il!]/g, '1')
    .replace(/[vV]/g, '/')
    .replace(/[:;]/g, '/')
    .replace(/[^\d/]/g, '')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '';
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 3) return `${parts[0]}/${parts[1]}/${parts[2]}`;
  if (parts.length === 2) {
    const [a, b] = parts;
    if (a.length === 2 && a[0] === '0') return `0/${a[1]}/${b}`;
    if (a.length === 3 && a[0] === '0') return `0/${a[1]}/${b}`;
    if (a === '0' && b.length >= 2) return `0/${b[0]}/${b.slice(1)}`;
    return '';
  }
  if (parts.length === 1) {
    const digits = parts[0];
    if (digits[0] === '0' && digits.length >= 3 && digits.length <= 5) {
      return `0/${digits[1]}/${digits.slice(2)}`;
    }
  }
  return '';
}

function normalizeShelf(raw: string): string {
  let out = '';
  for (const char of raw) {
    const digit = asDigit(char);
    if (!digit) return '';
    out += digit;
  }
  return out.replace(/^0+(?=\d)/, '');
}

function cleanToken(token: string): string {
  return token.replace(/^[~|"'`_,;:]+|[~|"'`_,;:]+$/g, '');
}

function cleanReference(raw: string): string {
  const upper = raw.toUpperCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const match = upper.match(/^(TT|FOC)-?(\d{8})-?(\d+)$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  return upper;
}

function digitsOnly(raw: string): string {
  let out = '';
  for (const char of raw) {
    const digit = asDigit(char);
    if (!digit) return '';
    out += digit;
  }
  return out;
}

// Convert an OCR-read time such as "12.1602", "12:16:07" or "12.16.02" into "HH:MM" and "HH:MM:SS".
function parseOcrTime(raw: string): { time: string; fullTime: string } | null {
  const text = raw.trim();
  const ampmMatch = text.match(/([AaPp])\.?[Mm]\.?/);
  const ampm = ampmMatch ? `${ampmMatch[1].toUpperCase()}M` : '';
  const match = text.match(/^([0-9OolIT]{1,2})\s*[.:]\s*([0-9OolIT]{2,4})(?:\s*[.:]\s*([0-9OolIT]{2}))?/);
  if (!match) return null;
  const hourDigits = digitsOnly(match[1]);
  const minuteDigits = digitsOnly(match[2]);
  if (!hourDigits || !minuteDigits) return null;
  const hour = Number(hourDigits);
  const minute = Number(minuteDigits.slice(0, 2));
  const secondsDigits = match[3] ? digitsOnly(match[3]) : minuteDigits.length === 4 ? minuteDigits.slice(2) : '';
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) return null;
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const fullTime = secondsDigits ? `${hh}:${mm}:${secondsDigits}` : `${hh}:${mm}`;
  return { time: ampm ? `${hh}:${mm} ${ampm}` : `${hh}:${mm}`, fullTime };
}

function formatCoordinate(token: string): string {
  const compact = token.replace(/,/g, '.');
  if (compact.includes('.')) return compact;
  if (/^\d{6,8}$/.test(compact)) return `${compact.slice(0, 2)}.${compact.slice(2)}`;
  return compact;
}

function parseImageLine(line: string, mappings: MappingEntry[], now: Date): { row: TicketRow | null; note: string } {
  return parseImageLineInner(line, mappings, now);
}

function parseImageLineInner(line: string, mappings: MappingEntry[], now: Date): { row: TicketRow | null; note: string } {
  const refMatch = line.match(/\b((?:TT|FOC)[\d\s_-]{8,})/i);
  if (!refMatch) return { row: null, note: '' };
  const referenceNumber = cleanReference(refMatch[1]);
  const baseRow = (): TicketRow => ({
    id: makeId(),
    facility: 'LCP',
    monthYear: '',
    date: '',
    province: '',
    area: '',
    referenceNumber,
    backbone: '',
    oltCause: '',
    description: '',
    clientsAffected: '',
    saNsa: 'SA',
    trouble: '',
    reportedBy: 'GNOC',
    downTime: '',
    endorseTime: formatNowLocal(now),
  });

  let rest = line.replace(refMatch[0], ' ');

  // DOWN TIME: date and time from the image. OCR often changes ":" into "." or drops it ("12.1602" = 12:16:02).
  let date = '';
  let monthYear = '';
  let time = '';
  let dtLine = '';
  const dtMatch = rest.match(
    /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s+([0-9OolIT]{1,2}\s*[.:]\s*[0-9OolIT]{2,4}(?:\s*[.:]\s*[0-9OolIT]{2})?(?:\s*[APap]\.?[Mm]\.?)?)/
  );
  if (dtMatch) {
    const ocrTime = parseOcrTime(dtMatch[2]);
    const parsed = parseDateTimeValue(ocrTime ? `${dtMatch[1]} ${ocrTime.time}` : dtMatch[1]);
    if (parsed) {
      date = parsed.date;
      monthYear = parsed.monthYear;
      time = parsed.time;
      const [month, day, year] = parsed.date.split('/');
      const isoDate = `${year}-${month}-${day}`;
      dtLine = ocrTime ? `${isoDate} ${ocrTime.fullTime}` : parsed.time ? `${isoDate} ${parsed.time}` : isoDate;
    }
    rest = rest.replace(dtMatch[0], ' ');
  }

  // STATUS at the end of the line.
  let status = '';
  const statusMatch = rest.match(/\b(DOWN|UP|RESTORED|ONGOING|CLEARED|RESOLVED|ACTIVE)\b/i);
  if (statusMatch) {
    status = statusMatch[1].toUpperCase();
    rest = rest.replace(statusMatch[0], ' ');
  }

  // LCP TAGGING, for example "GPN001 LP122".
  let tagNodeRaw = '';
  let tagNumber = '';
  const tagMatch = rest.match(/\b([A-Z0-9]{4,10})\s*-?\s*LP\s*(\d{1,4})\b/i);
  if (tagMatch) {
    tagNodeRaw = tagMatch[1].toUpperCase();
    tagNumber = tagMatch[2];
    rest = rest.replace(tagMatch[0], ' ');
  }

  // OLT PON PORT, for example "GPN001-OLT-02 0/1/9".
  let oltNodeRaw = '';
  let shelf = '';
  let port = '';
  const oltMatch = rest.match(/\b([A-Z0-9]{4,10})\s*[-–~]?\s*[0O]?\s*OLT\s*[-–~]*\s*([0-9OolITC]{1,2})\b/i);
  if (oltMatch) {
    oltNodeRaw = oltMatch[1].toUpperCase();
    shelf = normalizeShelf(oltMatch[2]);
    let after = rest.slice((oltMatch.index ?? 0) + oltMatch[0].length).trim();
    const portMatch = after.match(/^([0-9OoIl|'vV.:\/-]+)/);
    if (portMatch && /\d/.test(portMatch[1]) && !portMatch[1].includes('.')) {
      port = normalizePort(portMatch[1]);
      after = after.slice(portMatch[1].length);
    }
    rest = after;
  }

  // Remaining tokens: latitude, longitude, AFFECTED SUBS and IM SUBS.
  let latitude = '';
  let longitude = '';
  const counts: { value: string; repaired: boolean }[] = [];
  for (const rawToken of rest.split(/\s+/)) {
    const token = cleanToken(rawToken);
    if (!token || /^[~|'"`_,;:-]+$/.test(token)) continue;
    if (/^[0-9OolIT.,]+$/.test(token) && (token.includes('.') || token.replace(/[^0-9]/g, '').length >= 6)) {
      if (!latitude) latitude = formatCoordinate(token);
      else if (!longitude) longitude = formatCoordinate(token);
      continue;
    }
    const count = parseCountToken(token);
    if (count) counts.push(count);
  }

  const oltPrefix = oltNodeRaw ? repairNode(oltNodeRaw, mappings) : '';
  const tagPrefix = tagNodeRaw ? repairNode(tagNodeRaw, mappings) : '';
  const location = locationForPrefix(oltPrefix || tagPrefix, mappings);
  const area = location.area;
  const provinceName = location.province;
  const nodeDisplay = oltPrefix || oltNodeRaw || tagPrefix || tagNodeRaw;

  const notes: string[] = [];
  if (!area && !provinceName && (oltNodeRaw || tagNodeRaw)) notes.push('province/area (node not in mapping)');

  const latValue = Number(latitude);
  const longValue = Number(longitude);
  if (latitude && (!Number.isFinite(latValue) || latValue < 4 || latValue > 22)) notes.push('latitude');
  if (longitude && (!Number.isFinite(longValue) || longValue < 116 || longValue > 127)) notes.push('longitude');

  let portOk = false;
  if (port) {
    portOk = /^0\/\d{1,2}\/\d{1,3}$/.test(port);
    if (portOk && Number(port.split('/').pop()) > 16) portOk = false;
  }
  if (oltNodeRaw && !portOk) notes.push('OLT PON PORT');

  let clientsAffected = '';
  if (counts.length === 2) {
    clientsAffected = counts[0].value;
    if (counts[0].repaired || counts[1].repaired) notes.push('affected subs');
  } else if (counts.length >= 2) {
    clientsAffected = counts[0].value;
    notes.push('affected subs');
  } else {
    notes.push('affected subs');
  }

  const trouble = status && status !== 'DOWN' ? status : 'LCP DOWN';

  // TICKET DESCRIPTION 2: the ticket block in the standard FYA format.
  const oltLabel = shelf ? `${nodeDisplay}-OLT-${shelf.padStart(2, '0')}` : nodeDisplay;
  const nodeLink = [oltLabel, port].filter(Boolean).join(' ');
  const tagLine = [nodeDisplay, tagNumber ? `LP${tagNumber}` : ''].filter(Boolean).join(' ');
  // SA/NSA value: default is SA (image table has no SA/NSA field).
  const saNsa = 'SA';
  const titleParts = [
    saNsa,
    trouble.toUpperCase(),
    provinceName,
    `${oltLabel}${port ? ` (${port})` : ''} ${tagLine}`.trim(),
  ]
    .map((part) => part.trim())
    .filter(Boolean);
  const description = [
    'FYA',
    `"${referenceNumber}`,
    titleParts.join(' - '),
    '',
    'Affected Nodes/Links:',
    nodeLink || ' ',
    '',
    `Affected Clients: ${clientsAffected}`,
    `DT: ${dtLine}`,
    '---------------"',
  ].join('\n');

  const row = baseRow();
  row.monthYear = monthYear;
  row.date = date;
  row.province = formatProvinceColumn(provinceName);
  row.area = area;
  row.description = description;
  row.clientsAffected = clientsAffected;
  row.trouble = trouble;
  row.saNsa = saNsa;
  row.downTime = date ? (time ? `${date} ${time}` : date) : '';
  if (!dtMatch) notes.push('down time');

  const uniqueNotes = Array.from(new Set(notes));
  const note = uniqueNotes.length > 0 ? `Row ${referenceNumber}: check ${uniqueNotes.join(', ')}.` : '';
  return { row, note };
}

function formatNowLocal(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function parseTableImageText(text: string, mappings: MappingEntry[], now: Date = new Date()): ImageTableResult {
  const rows: TicketRow[] = [];
  const warnings: string[] = [];
  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    const result = parseImageLine(line, mappings, now);
    if (result.row) rows.push(result.row);
    if (result.note) warnings.push(result.note);
  }
  return { rows, warnings };
}
