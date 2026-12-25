import { formatProvinceColumn, makeId } from './format';
import { parseDateTimeValue } from './parser';
import { nextNapSequence } from './storage';
import type { MappingEntry, TicketRow } from './types';

export const NAP_FACILITY = 'NAP';
export const NAP_TROUBLE = 'NAP NO POWER';
export const NAP_SA_NSA = 'SA';
export const NAP_REPORTED_BY = 'GNOC';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_PATTERN =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

// Letters that OCR often reads instead of digits.
const DIGIT_CONFUSIONS: Record<string, string> = {
  O: '0', o: '0', Q: '0', D: '0', C: '0',
  I: '1', l: '1', '|': '1', '!': '1', T: '1',
  Z: '2', z: '2',
  a: '4', A: '4', '<': '4',
  S: '5', s: '5',
  G: '6', b: '6',
  '?': '7', '>': '7',
  B: '8',
};

function asDigit(char: string): string {
  if (char >= '0' && char <= '9') return char;
  return DIGIT_CONFUSIONS[char] ?? '';
}

function digitsFromToken(token: string): string {
  let out = '';
  for (const char of token) {
    const digit = asDigit(char);
    if (!digit) return '';
    out += digit;
  }
  return out;
}

function digitLikeCost(a: string, b: string): number {
  if (a === b) return 0;
  const aIsDigit = a >= '0' && a <= '9';
  const bIsDigit = b >= '0' && b <= '9';
  // Only treat a letter as its confused digit (for example O as 0), not two different letters.
  if (aIsDigit !== bIsDigit) {
    const letter = aIsDigit ? b : a;
    const digit = aIsDigit ? a : b;
    if (asDigit(letter) === digit) return 0.4;
  }
  // Painted Q often reads as O (for example MOP001 -> MQP001).
  if ((a === 'Q' && b === 'O') || (a === 'O' && b === 'Q')) return 0.4;
  return 1;
}

function editDistance(token: string, key: string): number {
  const rows = token.length + 1;
  const cols = key.length + 1;
  const costs = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) costs[i][0] = i;
  for (let j = 0; j < cols; j += 1) costs[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const substitution = digitLikeCost(token[i - 1], key[j - 1]);
      costs[i][j] = Math.min(costs[i - 1][j] + 1, costs[i][j - 1] + 1, costs[i - 1][j - 1] + substitution);
    }
  }
  return costs[token.length][key.length];
}

function matchCodeToken(token: string, keys: string[]): { key: string; score: number } | null {
  if (!/[A-Z]/.test(token) || !/[0-9]/.test(token)) return null;
  let bestKey = '';
  let bestScore = Number.POSITIVE_INFINITY;
  let secondScore = Number.POSITIVE_INFINITY;
  for (const key of keys) {
    if (Math.abs(key.length - token.length) > 1) continue;
    const score = editDistance(token, key);
    if (score < bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestKey = key;
    } else if (score < secondScore) {
      secondScore = score;
    }
  }
  if (!bestKey || bestScore > 1.5) return null;
  if (secondScore - bestScore < 0.35) return null;
  return { key: bestKey, score: bestScore };
}

// Find the likely NAP code (for example "MQ»001" or "MOP001" -> "MQP001") in the OCR text.
function findNapCode(text: string, mappings: MappingEntry[]): string {
  const entries = mappings
    .map((entry) => ({
      key: entry.prefix.trim().toUpperCase().replace(/\s+/g, ''),
      area: entry.area.trim().replace(/\s+/g, ' ').toUpperCase(),
    }))
    .filter((entry) => entry.key.length >= 4);
  const keys = Array.from(new Set(entries.map((entry) => entry.key)));
  if (keys.length === 0) return '';

  const tokens = new Set<string>();
  for (const line of text.split('\n')) {
    const cleaned = line.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
    if (!cleaned) continue;
    for (const token of cleaned.split(' ')) {
      if (token.length >= 4 && token.length <= 9) tokens.add(token);
    }
    const joined = cleaned.replace(/\s+/g, '');
    if (joined.length >= 4 && joined.length <= 9) tokens.add(joined);
  }

  let yielded = '';
  let yieldedScore = Number.POSITIVE_INFINITY;
  for (const token of tokens) {
    const hit = matchCodeToken(token, keys);
    if (!hit) continue;
    if (hit.score < yieldedScore) {
      yielded = hit.key;
      yieldedScore = hit.score;
      if (yieldedScore === 0) break;
    }
  }
  if (yielded) return yielded;

  // Stylized paint can hide the first letters of the code (for example "PO 01" for "MMP001").
  // When the location text from the photo matches only a few mapping rows, match the token
  // against the end of those codes.
  const plain = text.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const localKeys: string[] = [];
  for (const entry of entries) {
    if (entry.area.length < 4 || localKeys.includes(entry.key)) continue;
    const escaped = entry.area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^| )${escaped}( |$)`).test(plain)) localKeys.push(entry.key);
  }
  if (localKeys.length === 0 || localKeys.length > 20) return '';

  let partial = '';
  let partialScore = Number.POSITIVE_INFINITY;
  for (const token of tokens) {
    if (!/[A-Z]/.test(token) || !/[0-9]/.test(token)) continue;
    let bestKey = '';
    let bestScore = Number.POSITIVE_INFINITY;
    let secondScore = Number.POSITIVE_INFINITY;
    for (const key of localKeys) {
      let score = Number.POSITIVE_INFINITY;
      const minLength = Math.max(3, token.length - 1);
      const maxLength = Math.min(key.length, token.length + 1);
      for (let length = maxLength; length >= minLength; length -= 1) {
        if (length >= key.length && token.length === key.length) continue;
        const distance = editDistance(token, key.slice(key.length - length));
        if (distance < score) score = distance;
      }
      if (!Number.isFinite(score)) continue;
      if (score < bestScore) {
        secondScore = bestScore;
        bestScore = score;
        bestKey = key;
      } else if (score < secondScore) {
        secondScore = score;
      }
    }
    if (!bestKey || bestScore > 1.2) continue;
    if (secondScore - bestScore < 0.35) continue;
    if (bestScore < partialScore) {
      partial = bestKey;
      partialScore = bestScore;
      if (partialScore <= 0.4) break;
    }
  }
  return partial;
}

function voteValue(matches: Iterable<string>): string {
  const votes = new Map<string, number>();
  const order: string[] = [];
  for (const value of matches) {
    if (!votes.has(value)) order.push(value);
    votes.set(value, (votes.get(value) ?? 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const value of order) {
    const count = votes.get(value) ?? 0;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

// LP number, for example "LP 15", "LP120" or OCR "LPP 36".
function extractLp(text: string): string {
  const values: string[] = [];
  const pattern = /\bL[P9I]\s*[P9]?\s*[^A-Za-z0-9\n]{0,3}\s*([0-9OolISBG|]{1,4})(?![0-9A-Za-z])/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const digits = digitsFromToken(match[1]);
    if (!digits) continue;
    const value = Number(digits);
    if (!Number.isInteger(value) || value < 1 || value > 500) continue;
    values.push(String(value));
  }
  return voteValue(values);
}

// NP number, for example "NP 07" -> 7, "NPO2" -> 2, or a range "NP6-7".
// A box with separate NP1 and NP2 labels becomes "1-2".
function extractNp(text: string): string {
  const singleVotes = new Map<number, number>();
  const rangeVotes = new Map<string, number>();
  const rangeOrder: string[] = [];
  const pattern = /\bN[P9][O0]?\s*[^A-Za-z0-9\n]{0,3}\s*([0-9OolISBG|]{1,3})(?:\s*[-–]\s*([0-9OolISBG|]{1,3}))?(?![0-9A-Za-z])/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const firstDigits = digitsFromToken(match[1]);
    if (!firstDigits) continue;
    const first = Number(firstDigits);
    if (!Number.isInteger(first) || first < 1 || first > 99) continue;
    if (match[2]) {
      const secondDigits = digitsFromToken(match[2]);
      if (secondDigits) {
        const second = Number(secondDigits);
        if (Number.isInteger(second) && second > first && second <= 99) {
          const value = `${first}-${second}`;
          if (!rangeVotes.has(value)) rangeOrder.push(value);
          rangeVotes.set(value, (rangeVotes.get(value) ?? 0) + 1);
          continue;
        }
      }
    }
    singleVotes.set(first, (singleVotes.get(first) ?? 0) + 1);
  }

  if (rangeOrder.length > 0) {
    let bestRange = '';
    let bestCount = 0;
    for (const value of rangeOrder) {
      const count = rangeVotes.get(value) ?? 0;
      if (count > bestCount) {
        bestRange = value;
        bestCount = count;
      }
    }
    return bestRange;
  }
  if (singleVotes.size === 0) return '';

  let bestNum = 0;
  let bestCount = 0;
  for (const [num, count] of singleVotes) {
    if (count > bestCount || (count === bestCount && num < bestNum)) {
      bestNum = num;
      bestCount = count;
    }
  }
  // Include an adjacent NP label (for example NP1 and NP2 on the same box).
  const chosen = new Set<number>();
  for (const num of singleVotes.keys()) {
    if (num === bestNum || Math.abs(num - bestNum) === 1) chosen.add(num);
  }
  const sorted = Array.from(chosen).sort((a, b) => a - b);
  if (sorted.length > 1) return `${sorted[0]}-${sorted[sorted.length - 1]}`;
  return String(bestNum);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function extractTime(text: string): string {
  const ampm = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp])\.?\s*[Mm]\.?/);
  if (ampm) {
    const hour = Number(ampm[1]);
    const minute = Number(ampm[2]);
    if (hour >= 1 && hour <= 12 && minute <= 59) return `${pad2(hour)}:${ampm[2]} ${ampm[3].toUpperCase()}M`;
  }
  const h24 = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
  if (h24) {
    const hour = Number(h24[1]);
    const minute = Number(h24[2]);
    if (hour >= 0 && hour <= 23 && minute <= 59) return `${pad2(hour)}:${h24[2]}`;
  }
  return '';
}

interface NapDateTime {
  date: string;
  monthYear: string;
  time: string;
}

function extractNapDateTime(text: string, now: Date): NapDateTime {
  const time = extractTime(text);
  const direct = parseDateTimeValue(text);
  if (direct) {
    return { date: direct.date, monthYear: direct.monthYear, time: time || direct.time };
  }

  // Date without a year, for example a camera stamp that was partly cut off.
  const patterns = [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\.?\\b`, 'i'),
    new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const parsed = parseDateTimeValue(`${match[0]} ${now.getFullYear()}`);
    if (parsed) return { date: parsed.date, monthYear: parsed.monthYear, time: time || parsed.time };
  }
  return { date: '', monthYear: '', time: '' };
}

export interface NapScanInfo {
  code: string;
  lp: string;
  np: string;
  date: string;
  monthYear: string;
  time: string;
}

export function parseNapText(text: string, mappings: MappingEntry[], now: Date = new Date()): NapScanInfo {
  const normalized = text.replace(/\r\n?/g, '\n');
  const dateTime = extractNapDateTime(normalized, now);
  return {
    code: findNapCode(normalized, mappings),
    lp: extractLp(normalized),
    np: extractNp(normalized),
    ...dateTime,
  };
}

export function normalizeNapCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidNapCode(code: string): boolean {
  return /^[A-Z]{2,5}\d{2,5}[A-Z]?$/.test(code);
}

export interface NapManualEntry {
  code: string;
  lp: string;
  np: string;
}

// Manual entry formats: "BRI001 LP16 NP1-2", "UCP001 LP1 NP2", or a bare NAP code.
export function parseNapManualEntry(value: string): NapManualEntry | null {
  const text = value.toUpperCase().replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const full = text.match(
    /^([A-Z0-9]{4,10})\s+L[P9]?\s*(\d{1,4})\s+N[P9]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/
  );
  if (full) {
    const code = normalizeNapCode(full[1]);
    if (!isValidNapCode(code)) return null;
    const lp = Number(full[2]);
    const first = Number(full[3]);
    if (!Number.isInteger(lp) || lp < 1 || lp > 500) return null;
    if (!Number.isInteger(first) || first < 1 || first > 99) return null;
    let np = String(first);
    if (full[4]) {
      const second = Number(full[4]);
      if (!Number.isInteger(second) || second <= first || second > 99) return null;
      np = `${first}-${second}`;
    }
    return { code, lp: String(lp), np };
  }
  const code = normalizeNapCode(text);
  if (isValidNapCode(code)) return { code, lp: '', np: '' };
  return null;
}

function lookupNapLocation(code: string, mappings: MappingEntry[]): { area: string; province: string } {
  const key = normalizeNapCode(code);
  if (!key) return { area: '', province: '' };
  const entries = mappings
    .map((entry) => ({
      key: entry.prefix.trim().toUpperCase().replace(/\s+/g, ''),
      area: entry.area.trim().replace(/\s+/g, ' ').toUpperCase(),
      province: (entry.province ?? '').trim().replace(/\s+/g, ' ').toUpperCase(),
    }))
    .filter((entry) => entry.key.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  const hit =
    entries.find((entry) => key === entry.key) ??
    entries.find((entry) => key.startsWith(entry.key) || entry.key.startsWith(key));
  return hit ? { area: hit.area, province: hit.province } : { area: '', province: '' };
}

function formatNow(now: Date): string {
  return `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export interface NapRowResult {
  row: TicketRow;
  warnings: string[];
}

export function buildNapRow(
  scan: NapScanInfo,
  codeInput: string,
  mappings: MappingEntry[],
  now: Date = new Date()
): NapRowResult {
  const code = normalizeNapCode(codeInput || scan.code);
  const warnings: string[] = [];

  let date = scan.date;
  let monthYear = scan.monthYear;
  let time = scan.time;
  if (!date) {
    date = `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}/${now.getFullYear()}`;
    monthYear = `${MONTH_NAMES[now.getMonth()]}, ${now.getFullYear()}`;
    time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    warnings.push('down time (current time used)');
  } else if (!time) {
    time = '00:00';
    warnings.push('down time (no time in picture)');
  }

  const [month, day, year] = date.split('/');
  const isoDate = `${year}-${month}-${day}`;
  const sequence = nextNapSequence(isoDate);
  const referenceNumber = `FOC-${isoDate}-${String(sequence).padStart(7, '0')}`;

  const location = lookupNapLocation(code, mappings);
  if (!location.area && !location.province) warnings.push('province/area (NAP code not in mapping)');
  if (!scan.lp) warnings.push('LP number');
  if (!scan.np) warnings.push('NP number');

  // TICKET DESCRIPTION 2 format: <NAP CODE> LP<n> NP<n>
  const description = [code, scan.lp ? `LP${scan.lp}` : '', scan.np ? `NP${scan.np}` : '']
    .filter(Boolean)
    .join(' ');

  const row: TicketRow = {
    id: makeId(),
    facility: NAP_FACILITY,
    monthYear,
    date,
    province: formatProvinceColumn(location.province),
    area: location.area,
    referenceNumber,
    backbone: '',
    oltCause: '',
    description,
    clientsAffected: '',
    saNsa: NAP_SA_NSA,
    trouble: NAP_TROUBLE,
    reportedBy: NAP_REPORTED_BY,
    downTime: `${date} ${time}`,
    endorseTime: formatNow(now),
  };

  const unique = Array.from(new Set(warnings));
  const note = unique.length > 0 ? `Row ${referenceNumber}: check ${unique.join(', ')}.` : '';
  return { row, warnings: note ? [note] : [] };
}
