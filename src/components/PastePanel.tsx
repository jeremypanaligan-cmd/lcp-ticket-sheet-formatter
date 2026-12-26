import { useMemo } from 'react';
import { countTicketBlocks } from '../lib/parser';
import type { BatchMode } from '../lib/types';

interface PastePanelProps {
  value: string;
  onChange: (value: string) => void;
  onLoadSample: () => void;
  onClear: () => void;
  onParse: () => void;
  batchMode: BatchMode;
  onBatchModeChange: (mode: BatchMode) => void;
  shortcutsOn: boolean;
}

const PLACEHOLDER = `Paste raw ticket blocks here. Example:

FYA po,

"TT-20261220-0451
Start Time: 12/20/2026 08:15
Affected Users (From IM): 120
Province: BENGUET
Node: BGC005
Trouble: LCP DOWN
Mode: NSA"

---
FOC-2026-01187
DT: 12/20/2026 10:05 AM
Affected Clients: 12
Area: VIGAN
Trouble: FIBER CUT`;

export default function PastePanel({
  value,
  onChange,
  onLoadSample,
  onClear,
  onParse,
  batchMode,
  onBatchModeChange,
  shortcutsOn,
}: PastePanelProps) {
  const detected = useMemo(() => countTicketBlocks(value), [value]);
  const isReplace = batchMode === 'replace';
  const parseLabel = detected > 0
    ? `Parse ${detected} ${detected === 1 ? 'Ticket' : 'Tickets'} & ${isReplace ? 'Replace Table' : 'Append to Table'}`
    : isReplace
      ? 'Parse & Replace Table'
      : 'Parse & Append to Table';

  return (
    <section className="card p-3 sm:p-4" aria-labelledby="paste-heading">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="paste-heading" className="text-sm font-bold tracking-wide text-amber-300 uppercase">
          1. Raw Ticket Blocks
        </h2>
        <p className="text-xs text-slate-400" aria-live="polite">
          {detected > 0
            ? `${detected} ticket ${detected === 1 ? 'block' : 'blocks'} detected in the text box`
            : 'No ticket blocks detected yet'}
        </p>
      </div>

      <label htmlFor="raw-ticket-input" className="sr-only">
        Raw ticket blocks
      </label>
      <textarea
        id="raw-ticket-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (!shortcutsOn) return;
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (detected > 0) onParse();
          }
        }}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={9}
        className="field h-48 w-full resize-y font-mono text-[13px] leading-relaxed sm:h-56"
      />

      <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <button type="button" onClick={onParse} disabled={detected === 0} className="btn btn-primary w-full lg:w-auto lg:px-5">
          {parseLabel}
        </button>

        <div
          role="group"
          aria-label="Batch import mode"
          className="grid grid-cols-2 gap-1 rounded-lg border border-slate-600 bg-slate-950 p-1 lg:ml-2"
        >
          <button
            type="button"
            aria-pressed={isReplace}
            onClick={() => onBatchModeChange('replace')}
            className={`min-h-9 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
              isReplace ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Replace table (default)
          </button>
          <button
            type="button"
            aria-pressed={!isReplace}
            onClick={() => onBatchModeChange('append')}
            className={`min-h-9 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
              !isReplace ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Append to current table
          </button>
        </div>

        <div className="flex flex-wrap gap-2 lg:ml-auto">
          <button type="button" onClick={onLoadSample} className="btn btn-secondary flex-1 sm:flex-none">
            Load Sample Batch
          </button>
          <button
            type="button"
            onClick={onClear}
            className="btn btn-ghost flex-1 border border-slate-700 sm:flex-none"
            title="Clear the paste area. Current table rows stay."
          >
            Clear
          </button>
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-400">
        {isReplace
          ? 'Replace mode: parsing a new batch REPLACES all rows in the table.'
          : 'Append mode: parsed rows are ADDED after the rows already in the table.'}
        {shortcutsOn && ' Shortcut keys are on: press Enter in the text box to parse (Shift+Enter for a new line), then Ctrl+C to copy the table data.'}
      </p>
    </section>
  );
}
