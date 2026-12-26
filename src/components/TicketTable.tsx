import { COLUMNS } from '../lib/defaults';
import type { FieldKey, TicketRow } from '../lib/types';

interface TicketTableProps {
  rows: TicketRow[];
  duplicateRefs: Set<string>;
  onUpdate: (id: string, key: FieldKey, value: string) => void;
  onDelete: (id: string) => void;
}

export default function TicketTable({ rows, duplicateRefs, onUpdate, onDelete }: TicketTableProps) {
  return (
    <div
      className="max-h-[70vh] overflow-auto rounded-xl border border-slate-700 bg-slate-900 shadow-xl"
      tabIndex={0}
      aria-label="Parsed ticket table. Scroll sideways to see all 15 columns."
    >
      <table className="w-max border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th
                key={column.key}
                scope="col"
                title={column.label || 'Blank separator column'}
                className={`sticky top-0 z-20 border-b-2 border-amber-500/70 bg-slate-800 px-2 py-2.5 text-[11px] leading-tight font-bold tracking-wide break-words whitespace-pre-line text-amber-300 uppercase ${column.widthClass}`}
              >
                {column.label || <span aria-hidden="true">&nbsp;</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => {
            const refKey = row.referenceNumber.trim().toUpperCase();
            const isDuplicate = refKey !== '' && duplicateRefs.has(refKey);
            return (
              <tr key={row.id} className={isDuplicate ? 'bg-rose-950/50' : 'bg-slate-900 hover:bg-slate-800/50'}>
                {COLUMNS.map((column) => {
                  const value = row[column.key];
                  const ariaLabel = `${column.label.split('\n').join(' ')} row ${rowIndex + 1}`;
                  const base = `${column.widthClass} ${column.align === 'right' ? 'text-right' : ''}`;

                  return (
                    <td key={column.key} className="border-b border-slate-800 p-0 align-top">
                      {column.multiline ? (
                        <textarea
                          value={value}
                          onChange={(event) => onUpdate(row.id, column.key, event.target.value)}
                          rows={Math.min(14, Math.max(3, value.split('\n').length))}
                          spellCheck={false}
                          aria-label={ariaLabel}
                          className={`${base} cell-input resize-y text-xs leading-relaxed`}
                        />
                      ) : column.key === 'downTime' ? (
                        <div className={`flex items-center ${column.widthClass}`}>
                          <input
                            type="text"
                            value={value}
                            onChange={(event) => onUpdate(row.id, column.key, event.target.value)}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={ariaLabel}
                            className="cell-input w-full min-w-0 flex-1 font-semibold text-amber-200"
                          />
                          <button
                            type="button"
                            onClick={() => onDelete(row.id)}
                            title="Delete this row"
                            aria-label={`Delete row ${rowIndex + 1}${row.referenceNumber ? `, ${row.referenceNumber}` : ''}`}
                            className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-500/40 bg-rose-500/10 text-xs font-bold text-rose-300 hover:bg-rose-500/30 hover:text-rose-100 focus-visible:outline-2 focus-visible:outline-rose-400"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <>
                          <input
                            type="text"
                            inputMode={column.inputMode ?? 'text'}
                            value={value}
                            onChange={(event) => onUpdate(row.id, column.key, event.target.value)}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={ariaLabel}
                            className={`${base} cell-input ${column.emphasis ? 'font-bold text-amber-100' : ''}`}
                          />
                          {column.key === 'referenceNumber' && isDuplicate && (
                            <span className="mb-1 ml-2 inline-block rounded bg-rose-500/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-rose-200 uppercase">
                              duplicate
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
