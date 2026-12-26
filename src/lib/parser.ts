import { PROVINCES } from './defaults';
import { formatProvinceColumn, makeId } from './format';
import type { MappingEntry, TicketRow } from './types';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_LOOKUP: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const MONTH_PATTERN =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

const FYA_LINE = /^\s*["']?(?:fya(?:\s+po)?|for\s+your\s+action(?:\s+po)?)\s*[,:;\-]?\s*["']?\s*$/i;
const FYA_INLINE = /^(?:fya(?:\s+po)?|for\s+your\s+action(?:\s+po)?)\s*[,:;\-]?\s*/i;
const SEPARATOR_LINE = /^\s*["']?\s*(?:-{3,}|={3,}|_{5,})\s*["']?\s*$/;
const REF_LINE = /^\s*["']?\s*(?:TT|FOC)[\s_-]?[A-Z0-9][A-Z0-9_-]*\b/i;

const PROVINCES_LONGEST_FIRST = [...PROVINCES].sort((a, b) => b.length - a.length);

export interface ParsedDateTime {
  date: string;
  monthYear: string;
  time: string;
}

export interface ParseBatchResult {
  rows: TicketRow[];
  warnings: string[];
  blockCount: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function buildDate(year: number, month: number, day: number, time: string): ParsedDateTime | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(year, month - 1, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null;
  return {
    date: `${pad2(month)}/${pad2(day)}/${year}`,
    monthYear: `${MONTH_NAMES[month - 1]}, ${year}`,
    time,
  };
}

function monthFromName(name: string): number {
  const key = name.toLowerCase().replace(/\./g, '');
  return MONTH_LOOKUP[key] ?? MONTH_LOOKUP[key.slice(0, 4)] ?? MONTH_LOOKUP[key.slice(0, 3)] ?? 0;
}

function normalizeTime(value: string): string {
  const ampm = value.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp])\.?[Mm]\.?/);
  if (ampm) {
    const hour = Number(ampm[1]);
    if (hour >= 1 && hour <= 12) return `${pad2(hour)}:${ampm[2]} ${ampm[3].toUpperCase()}M`;
  }
  const h24 = value.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
  if (h24) {
    const hour = Number(h24[1]);
    if (hour >= 0 && hour <= 23) return `${pad2(hour)}:${h24[2]}`;
  }
  return '';
}

// Accepts "MM/DD/YYYY", "M/D/YY", "YYYY-MM-DD", "Month D, YYYY" and "D Month YYYY", with an optional time.
export function parseDateTimeValue(value: string): ParsedDateTime | null {
  const text = value.trim();
  if (!text) return null;
  const time = normalizeTime(text);

  let match = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (match) return buildDate(Number(match[1]), Number(match[2]), Number(match[3]), time);

  match = text.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})\b/);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    let year = Number(match[3]);
    if (match[3].length === 2) year += 2000;
    let month = first;
    let day = second;
    if (first > 12 && second <= 12) {
      month = second;
      day = first;
    }
    const built = buildDate(year, month, day, time);
    if (built) return built;
  }

  match = text.match(new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'));
  if (match) {
    return buildDate(Number(match[3]), monthFromName(match[1]), Number(match[2]), time);
  }

  match = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\.?,?\\s+(\\d{4})\\b`, 'i'));
  if (match) {
    return buildDate(Number(match[3]), monthFromName(match[2]), Number(match[1]), time);
  }

  return null;
}

// Current date and time as MM/DD/YYYY HH:MM (24-hour), used for ENDORSE TIME.
function formatNow(now: Date): string {
  return `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

// No down time in the ticket: use the current date and time.
function fallbackDate(now: Date): ParsedDateTime {
  return {
    date: `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}/${now.getFullYear()}`,
    monthYear: `${MONTH_NAMES[now.getMonth()]}, ${now.getFullYear()}`,
    time: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
  };
}

function extractDateTime(text: string, now: Date): ParsedDateTime {
  const labeled = text.match(
    /\b(?:start\s*time|start\s*dt|down\s*time|dt)\b[ \t]*(?:\([^)\n]*\))?[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (labeled) {
    const parsed = parseDateTimeValue(labeled[1]);
    if (parsed) return parsed;
  }
  const loose = text.match(
    /\b(?:start\s*time|start\s*dt|down\s*time|dt)\b[ \t]*(?:\([^)\n]*\))?[ \t]+([^\n]+)/i
  );
  if (loose) {
    const parsed = parseDateTimeValue(loose[1]);
    if (parsed) return parsed;
  }
  return parseDateTimeValue(text) ?? fallbackDate(now);
}

// GNOC OLT/SWITCH ticket check: an OLT/SWITCH node code, or an OLT/SWITCH title line, and no LCP trouble.
const OLT_NODE_CODE = /\b[A-Z]{2,6}\d{2,5}-(?:OLT|SW|SWITCH)-\d+\b/i;

function isOltTicketText(text: string): boolean {
  if (/\bLCP\s+DOWN\b/i.test(text)) return false;
  if (OLT_NODE_CODE.test(text)) return true;
  return /(?:^|\|)\s*(?:SA|NSA)\s*[-|]\s*(?:OLT|SWITCH)\b/i.test(text) || /\|\s*(?:OLT|SWITCH)\b/i.test(text);
}

// Pipe title line "REF | ... | SA/NSA | TROUBLE | PROVINCE | NODE": the field before the province,
// or the field after SA/NSA when the province is not in the line.
function pipeTitleTrouble(line: string): string {
  const parts = line.split('|').map((part) => part.trim()).filter(Boolean);
  const provinceIndex = parts.findIndex((part) => PROVINCES_LONGEST_FIRST.includes(part.toUpperCase().replace(/\s+/g, ' ')));
  if (provinceIndex > 0) {
    const candidate = parts[provinceIndex - 1];
    if (candidate && !/^(?:SA|NSA)$/i.test(candidate)) return candidate.toUpperCase();
  }
  const modeIndex = parts.findIndex((part) => /^(?:SA|NSA)$/i.test(part));
  if (modeIndex >= 0 && parts[modeIndex + 1]) return parts[modeIndex + 1].toUpperCase();
  return '';
}

// TROUBLE for NAP pipe tickets, for example "TT-... | LASTMILE | MINOR | SA | NAP DOWN | ILOCOS NORTE | BRI001 LP16 NP2".
export function extractNapTrouble(text: string): string {
  const lines = text.split('\n').map((line) => line.trim());
  const line = lines.find((value) => value.includes('|') && /\b(?:SA|NSA)\b/i.test(value) && /\bNAP\b/i.test(value));
  if (line) {
    const trouble = pipeTitleTrouble(line);
    if (trouble) return trouble;
  }
  const napDown = text.match(/\bNAP\s+(?:DOWN|UPLINK\s+DOWN|LOW\s+POWER|NO\s+POWER)\b/i);
  return napDown ? napDown[0].toUpperCase().replace(/\s+/g, ' ') : '';
}

// TROUBLE for OLT/SWITCH tickets: the words after "SA -"/"NSA -" (or the pipe field) before the province.
export function extractOltTrouble(text: string): string {
  const lines = text.split('\n').map((line) => line.trim());
  const pipeLine = lines.find(
    (value) => value.includes('|') && /\b(?:SA|NSA)\b/i.test(value) && /\b(?:OLT|SWITCH)\b/i.test(value)
  );
  if (pipeLine) return pipeTitleTrouble(pipeLine);

  const line = lines.find((value) => /^(?:SA|NSA)\s+-\s*(?:OLT|SWITCH)\b/i.test(value)) ?? '';
  if (!line) return '';

  const segments = line.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  if (segments.length >= 2) {
    const modeIndex = segments.findIndex((part) => /^(?:SA|NSA)$/i.test(part));
    const trouble = segments[(modeIndex >= 0 ? modeIndex : 0) + 1];
    if (trouble) return trouble.toUpperCase();
  }
  return '';
}

export function cleanTicketBlock(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && (lines[0].trim() === '' || FYA_LINE.test(lines[0]))) lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  let text = lines.join('\n').trim();
  if (text === '') return '';

  // Remove one pair of wrapping quotes when the alert block is quoted.
  if (text.startsWith('"') || text.startsWith('“')) {
    text = text.slice(1);
    if (text.endsWith('"') || text.endsWith('”')) text = text.slice(0, -1);
    text = text.trim();
  }
  text = text.replace(FYA_INLINE, '').trim();
  return text;
}

export function splitTicketBlocks(raw: string): string[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const chunks: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (SEPARATOR_LINE.test(line)) {
      chunks.push(current.join('\n'));
      current = [];
    } else {
      current.push(line);
    }
  }
  chunks.push(current.join('\n'));

  let blocks = chunks.map(cleanTicketBlock).filter((block) => block.length > 0);

  // No "---" separators: split before each line that starts with a TT/FOC reference.
  if (blocks.length === 1) {
    const inner = blocks[0].split('\n');
    const starts: number[] = [];
    inner.forEach((line, index) => {
      if (REF_LINE.test(line)) starts.push(index);
    });
    if (starts.length > 1) {
      blocks = starts
        .map((start, i) => cleanTicketBlock(inner.slice(start, i + 1 < starts.length ? starts[i + 1] : inner.length).join('\n')))
        .filter((block) => block.length > 0);
    }
  }

  return blocks.filter((block) => /[A-Za-z0-9]/.test(block));
}

export function countTicketBlocks(raw: string): number {
  return splitTicketBlocks(raw).length;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface MappingLocation {
  area: string;
  province: string;
}

function resolveLocationFromMappings(upperText: string, mappings: MappingEntry[]): MappingLocation {
  const entries = mappings
    .map((entry) => ({
      key: entry.prefix.trim().toUpperCase().replace(/\s+/g, ''),
      area: entry.area.trim().replace(/\s+/g, ' ').toUpperCase(),
      province: entry.province.trim().replace(/\s+/g, ' ').toUpperCase(),
    }))
    .filter((entry) => entry.key.length > 0 && entry.area.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  if (entries.length === 0) return { area: '', province: '' };

  const nodePattern = /\b[A-Z]{2,6}\d{2,5}[A-Z]?(?![A-Z0-9])/g;
  let match: RegExpExecArray | null;
  while ((match = nodePattern.exec(upperText)) !== null) {
    const node = match[0];
    const hit = entries.find((entry) => node === entry.key || node.startsWith(entry.key));
    if (hit) return { area: hit.area, province: hit.province };
  }
  return { area: '', province: '' };
}

function cleanValue(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/[ \t]+/g, ' ').replace(/[\s.;,:-]+$/, '').trim();
}

export interface ParseBlockResult {
  row: TicketRow;
  warnings: string[];
}

export function parseTicketBlock(
  block: string,
  mappings: MappingEntry[],
  now: Date = new Date(),
  index = 0
): ParseBlockResult {
  const text = block;
  const upper = text.toUpperCase();
  const warnings: string[] = [];

  // REFERENCE NUMBER
  let referenceNumber = '';
  const refLabeled = text.match(
    /\b(?:reference\s*(?:number|no\.?|#)?|ref(?:erence)?\.?\s*(?:no\.?|#)?|ticket\s*(?:no\.?|number|#))\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9_-]{2,40})/i
  );
  if (refLabeled) referenceNumber = refLabeled[1].trim().toUpperCase();
  if (!referenceNumber) {
    const generic = text.match(/\b((?:TT|FOC)[\s_-]?[A-Z0-9][A-Z0-9_-]{2,})\b/i);
    if (generic) referenceNumber = generic[1].trim().toUpperCase().replace(/\s+/g, '-');
  }
  if (!referenceNumber) warnings.push(`Block ${index + 1} has no reference number.`);

  // MONTH YEAR, DATE, DOWN TIME
  const dt = extractDateTime(text, now);

  // NO. CLIENTS AFFECTED
  let clientsAffected = '';
  const clientsMatch =
    text.match(/\baffected\s+(?:users?|clients?|subscribers?|customers?)\b[ \t]*(?:\(\s*from\s*im\s*\))?[ \t]*[:\-]?[ \t]*([\d,]+)/i) ??
    text.match(/\b(?:no\.?\s*of\s+)?affected\s*[:\-][ \t]*([\d,]+)/i);
  if (clientsMatch) clientsAffected = clientsMatch[1].replace(/,/g, '');

  const isOltTicket = isOltTicketText(text);

  // PROVINCE: uppercase, every space becomes "_" (MOUNTAIN PROVINCE becomes MT_PROVINCE).
  let province = '';
  // Only treat "Province:" as a label at the start of a line, so the words "MOUNTAIN PROVINCE -" in a title are not read as a label.
  const provinceLabeled = text.match(/(?:^|\n)[ \t]*province\b[ \t]*[:\-][ \t]*([^\n,;]+)/i);
  if (provinceLabeled) {
    province = provinceLabeled[1].replace(/\s+/g, ' ').trim().toUpperCase();
  } else {
    for (const candidate of PROVINCES_LONGEST_FIRST) {
      const pattern = new RegExp(`\\b${escapeRegExp(candidate).replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (pattern.test(text)) {
        province = candidate;
        break;
      }
    }
  }
  const location = resolveLocationFromMappings(upper, mappings);
  // When the ticket does not state a province, use the province for the node code from the mapping table.
  if (!province) province = location.province;
  if (province) province = formatProvinceColumn(province);

  // AREA: explicit "Area:" first, then the user's node-to-area table. Never guessed.
  let area = '';
  const areaLabeled = text.match(/\barea\s*[:\-]\s*([^\n,;]+)/i);
  if (areaLabeled) area = areaLabeled[1].replace(/\s+/g, ' ').trim().toUpperCase();
  if (!area) area = location.area;

  // FOR BACKBONE (DWDM/NPE) / FOR OLT (cause of DT): one column.
  // Link type DWDM/NPE from the ticket, then the cause of DT.
  let backbone = '';
  const backboneLabeled = text.match(
    /\b(?:for\s+backbone(?:\s+type\s+of\s+link)?|backbone(?:\s+type)?|type\s+of\s+link|link\s+type)\b[ \t]*(?:\([^)\n]*\))?[ \t]*[:\-]?[ \t]*([^\n]*)/i
  );
  if (backboneLabeled) {
    const token = backboneLabeled[1].toUpperCase().match(/\b(DWDM|NPE)\b/);
    if (token) backbone = token[1];
  }
  if (!backbone) {
    const token = upper.match(/\b(DWDM|NPE)\b/);
    if (token) backbone = token[1];
  }

  // Cause of DT (for OLT/SWITCH tickets)
  let causeOfDt = '';
  const cause = text.match(/\b(?:(?:for\s+)?olt\s+)?cause(?:\s+(?:of|for)\s+dt)?\b[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (cause) causeOfDt = cleanValue(cause[1]);

  // SA/NSA: use the value in the ticket, default is SA.
  let saNsa = 'SA';
  const modeLabeled = text.match(
    /\b(?:sa\s*\/\s*nsa|sa-nsa|network\s+mode|access\s+mode|mode|network)\b[ \t]*[:\-][ \t]*(NSA|SA)\b/i
  );
  let modeInTicket = Boolean(modeLabeled);
  if (modeLabeled) saNsa = modeLabeled[1].toUpperCase();
  else if (/\bNSA\b/.test(upper)) {
    saNsa = 'NSA';
    modeInTicket = true;
  } else if (/\bSA\b/.test(upper)) {
    saNsa = 'SA';
    modeInTicket = true;
  }

  // TICKET DESCRIPTION 2: add the default SA to the ticket description when the ticket has no SA/NSA.
  let description = text;
  if (!modeInTicket) {
    const lines = description.split('\n');
    const titleIndex = lines.findIndex((line) => /^\s*(?:MULTIPLE\s+)?LCP\s+DOWN\b/i.test(line));
    if (titleIndex >= 0) {
      lines[titleIndex] = `SA - ${lines[titleIndex].trim()}`;
    } else {
      const insertAt = lines.length > 0 && REF_LINE.test(lines[0]) ? 1 : 0;
      lines.splice(insertAt, 0, 'SA');
    }
    description = lines.join('\n');
  }

  // TROUBLE
  let trouble = isOltTicket ? extractOltTrouble(text) : '';
  const troubleLabeled = text.match(/\btrouble(?:\s+type)?\b[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (troubleLabeled) trouble = cleanValue(troubleLabeled[1]).toUpperCase();
  if (!trouble && /\bNAP\b/.test(upper)) trouble = extractNapTrouble(text);
  if (!trouble) {
    if (/MULTIPLE\s+LCP\s+DOWN/i.test(text)) trouble = 'MULTIPLE LCP DOWN';
    else if (/LCP\s+DOWN/i.test(text)) trouble = 'LCP DOWN';
  }
  // NAP DOWN in the ticket description is written as NAP NO POWER in the table.
  if (trouble.trim().toUpperCase() === 'NAP DOWN') trouble = 'NAP NO POWER';

  // FACILITY: explicit "Facility:" first, then NAP for FOC/NAP alerts, else LCP.
  let facility = '';
  const facilityLabeled = text.match(/\bfacility\b[ \t]*[:\-][ \t]*([A-Za-z0-9]+)/i);
  if (facilityLabeled) facility = facilityLabeled[1].toUpperCase();
  if (!facility) {
    if (/\bNAP\b/.test(upper) || /^FOC[-_\s]/i.test(referenceNumber)) facility = 'NAP';
    else if (isOltTicket) facility = 'OLT/SWITCH';
    else facility = 'LCP';
  }

  // OLT/SWITCH tickets: the column holds the cause of DT (default TBD). Other tickets hold the link type.
  if (isOltTicket || facility === 'OLT/SWITCH') {
    backbone = causeOfDt || 'TBD';
  } else if (!backbone) {
    backbone = causeOfDt;
  }

  // REPORTED BY: explicit value first, then the default GNOC.
  let reportedBy = 'GNOC';
  const reported = text.match(/\breported\s+by\b[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (reported) {
    const value = cleanValue(reported[1]);
    if (value) reportedBy = value;
  }

  const row: TicketRow = {
    id: makeId(),
    facility,
    monthYear: dt.monthYear,
    date: dt.date,
    province,
    area,
    referenceNumber,
    backbone,
    spacer: '',
    description,
    clientsAffected,
    saNsa,
    trouble,
    reportedBy,
    downTime: dt.time ? `${dt.date} ${dt.time}` : dt.date,
    endorseTime: formatNow(now),
  };

  return { row, warnings };
}

export function parseBatch(raw: string, mappings: MappingEntry[], now: Date = new Date()): ParseBatchResult {
  const blocks = splitTicketBlocks(raw);
  const rows: TicketRow[] = [];
  const warnings: string[] = [];
  blocks.forEach((block, index) => {
    const result = parseTicketBlock(block, mappings, now, index);
    rows.push(result.row);
    warnings.push(...result.warnings);
  });
  return { rows, warnings, blockCount: blocks.length };
}
