export type FieldKey =
  | 'facility'
  | 'monthYear'
  | 'date'
  | 'province'
  | 'area'
  | 'referenceNumber'
  | 'backbone'
  | 'oltCause'
  | 'description'
  | 'clientsAffected'
  | 'saNsa'
  | 'trouble'
  | 'reportedBy'
  | 'downTime'
  | 'endorseTime';

export type TicketRow = { id: string } & Record<FieldKey, string>;

export interface ColumnDef {
  key: FieldKey;
  label: string;
  widthClass: string;
  multiline?: boolean;
  inputMode?: 'text' | 'numeric';
  align?: 'right';
  emphasis?: boolean;
}

export interface MappingEntry {
  id: string;
  prefix: string;
  province: string;
  area: string;
}

export type BatchMode = 'replace' | 'append';

export interface ToastMessage {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}
