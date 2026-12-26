import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ImagePanel from './components/ImagePanel';
import InstallBanner from './components/InstallBanner';
import KpiBar from './components/KpiBar';
import NapPanel from './components/NapPanel';
import PastePanel from './components/PastePanel';
import SettingsDrawer from './components/SettingsDrawer';
import TicketTable from './components/TicketTable';
import Toast from './components/Toast';
import { CheckIcon, CopyIcon } from './components/icons';
import { copyTextToClipboard, rowsToMatrix, toTsv } from './lib/export';
import { parseBatch } from './lib/parser';
import { SAMPLE_BATCH } from './lib/sample';
import { loadMappings, loadRows, loadShortcuts, saveMappings, saveRows, saveShortcuts } from './lib/storage';
import type { BatchMode, FieldKey, MappingEntry, ToastMessage, TicketRow } from './lib/types';

export default function App() {
  const [activeTab, setActiveTab] = useState<'lcp' | 'nap'>('lcp');
  const [rawInput, setRawInput] = useState('');
  const [rows, setRows] = useState<TicketRow[]>(() => loadRows());
  const [mappings, setMappings] = useState<MappingEntry[]>(() => loadMappings());
  const [batchMode, setBatchMode] = useState<BatchMode>('replace');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [copied, setCopied] = useState(false);
  const [shortcutsOn, setShortcutsOn] = useState<boolean>(() => loadShortcuts());
  const toastTimer = useRef<number | null>(null);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    saveRows(rows);
  }, [rows]);
  useEffect(() => {
    saveMappings(mappings);
  }, [mappings]);
  useEffect(() => {
    saveShortcuts(shortcutsOn);
  }, [shortcutsOn]);
  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  const showToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), kind, text });
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const duplicateRefs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = row.referenceNumber.trim().toUpperCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const duplicates = new Set<string>();
    counts.forEach((count, key) => {
      if (count > 1) duplicates.add(key);
    });
    return duplicates;
  }, [rows]);
  const duplicateList = useMemo(() => Array.from(duplicateRefs), [duplicateRefs]);

  const handleLoadSample = () => {
    setRawInput(SAMPLE_BATCH);
    showToast('info', 'Sample batch loaded. Press the amber Parse button to put it in the table.');
  };

  const handleClearInput = () => {
    setRawInput('');
    setParseWarnings([]);
    showToast('info', 'Paste area cleared. Table rows are unchanged.');
  };

  const handleParse = () => {
    const parsed = parseBatch(rawInput, mappings, new Date());
    if (parsed.rows.length === 0) {
      showToast('error', 'No ticket blocks found. Paste at least one ticket block, then parse again.');
      return;
    }
    const noun = parsed.rows.length === 1 ? 'ticket' : 'tickets';
    if (batchMode === 'replace') {
      setRows(parsed.rows);
      showToast('ok', `Parsed ${parsed.rows.length} ${noun}. Table replaced.`);
    } else {
      setRows((previous) => [...previous, ...parsed.rows]);
      showToast('ok', `Parsed ${parsed.rows.length} ${noun}. Added after the current rows.`);
    }
    setParseWarnings(parsed.warnings);
  };

  const handleImageRows = (imageRows: TicketRow[], imageWarnings: string[]) => {
    const noun = imageRows.length === 1 ? 'ticket' : 'tickets';
    if (batchMode === 'replace') {
      setRows(imageRows);
      showToast('ok', `Picture read: ${imageRows.length} ${noun}. Table replaced.`);
    } else {
      setRows((previous) => [...previous, ...imageRows]);
      showToast('ok', `Picture read: ${imageRows.length} ${noun}. Added after the current rows.`);
    }
    setParseWarnings(imageWarnings);
  };

  const handleUpdateCell = useCallback((id: string, key: FieldKey, value: string) => {
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, [key]: value } : row)));
  }, []);

  const handleDeleteRow = useCallback((id: string) => {
    setRows((previous) => previous.filter((row) => row.id !== id));
  }, []);

  const handleReset = () => {
    if (rows.length > 0 && !window.confirm('Clear all table rows and the paste area?')) return;
    setRows([]);
    setRawInput('');
    setParseWarnings([]);
    showToast('info', 'Table cleared. Ready for a new batch.');
  };

  const handleCopyData = useCallback(async () => {
    if (rows.length === 0) {
      showToast('error', 'There are no rows to copy.');
      return;
    }
    const ok = await copyTextToClipboard(toTsv(rowsToMatrix(rows)));
    if (ok) {
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
      showToast('ok', `Copied ${rows.length} data ${rows.length === 1 ? 'row' : 'rows'}.`);
    } else {
      showToast('error', 'Could not copy to the clipboard. Try again from a secure page (https or localhost).');
    }
  }, [rows, showToast]);

  // Shortcut keys: Ctrl+C (Cmd+C on Mac) copies the table data after a parse or an OCR read.
  useEffect(() => {
    if (!shortcutsOn) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'c') return;
      if (rows.length === 0) return;
      const selection = window.getSelection();
      if (selection && selection.toString().length > 0) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        if (target.tagName === 'TEXTAREA' && document.activeElement === target) {
          const area = target as HTMLTextAreaElement;
          if (area.selectionStart !== area.selectionEnd) return;
        } else {
          return;
        }
      }
      event.preventDefault();
      void handleCopyData();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOn, rows, handleCopyData]);

  const duplicatePreview = duplicateList.slice(0, 6).join(', ');
  const duplicateMore = duplicateList.length > 6 ? `, +${duplicateList.length - 6} more` : '';

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-3 py-2.5 sm:px-5">
          <img src="icons/icon.svg" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold tracking-tight text-slate-50 sm:text-xl">
              FOOM Ticket Sheet Formatter
            </h1>
            <p className="hidden truncate text-xs text-slate-400 sm:block">
              GNOC Ticket and LOCAL Ticket modules · works offline
            </p>
          </div>
          <button type="button" onClick={() => setSettingsOpen(true)} className="btn btn-secondary" aria-haspopup="dialog">
            Settings
          </button>
        </div>
      </header>

      <InstallBanner />

      <main className="mx-auto max-w-[1600px] space-y-4 px-3 py-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div
          role="tablist"
          aria-label="Ticket modules"
          className="inline-flex gap-1 rounded-xl border border-slate-700 bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            id="tab-lcp"
            aria-selected={activeTab === 'lcp'}
            aria-controls="panel-lcp"
            onClick={() => setActiveTab('lcp')}
            className={`min-h-9 rounded-lg px-5 text-sm font-bold transition-colors ${
              activeTab === 'lcp' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            GNOC Ticket
          </button>
          <button
            type="button"
            role="tab"
            id="tab-nap"
            aria-selected={activeTab === 'nap'}
            aria-controls="panel-nap"
            disabled
            title="Ongoing development"
            className="min-h-9 cursor-not-allowed rounded-lg px-5 text-sm font-bold text-slate-500 opacity-60"
          >
            LOCAL Ticket
          </button>
        </div>
        <p className="text-xs text-slate-400">LOCAL Ticket: ongoing development</p>
        </div>

        {activeTab === 'lcp' ? (
          <div role="tabpanel" id="panel-lcp" aria-labelledby="tab-lcp" className="space-y-4">
        <PastePanel
          value={rawInput}
          onChange={setRawInput}
          onLoadSample={handleLoadSample}
          onClear={handleClearInput}
          onParse={handleParse}
          batchMode={batchMode}
          onBatchModeChange={setBatchMode}
          shortcutsOn={shortcutsOn}
        />

        <ImagePanel mappings={mappings} onRows={handleImageRows} />

        <KpiBar rows={rows} />

        <section aria-label="Parsed table" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-sm font-bold tracking-wide text-slate-300 uppercase">
              Parsed Table
              <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 font-mono text-xs text-amber-300">{rows.length}</span>
            </h2>
            <button
              type="button"
              onClick={() => void handleCopyData()}
              disabled={rows.length === 0}
              className="btn btn-accent"
              title="Copy all data rows to the clipboard."
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? 'Copied!' : 'Copy Data'}
            </button>
            <button type="button" onClick={handleReset} className="btn btn-danger">
              Reset / New Batch
            </button>
          </div>

          {duplicateList.length > 0 && (
            <div role="status" className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-sm text-rose-100">
              <span className="font-bold">Duplicate warning:</span> {duplicatePreview}
              {duplicateMore} {duplicateList.length === 1 ? 'appears' : 'appear'} more than once. Check before you copy.
            </div>
          )}

          {parseWarnings.length > 0 && (
            <div role="status" className="rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-sm text-amber-100">
              <span className="font-bold">Parser notes:</span> {parseWarnings.join(' ')}
            </div>
          )}

          {rows.length > 0 ? (
            <TicketTable rows={rows} duplicateRefs={duplicateRefs} onUpdate={handleUpdateCell} onDelete={handleDeleteRow} />
          ) : (
            <div className="card flex flex-col items-center justify-center gap-2 p-8 text-center">
              <p className="text-base font-bold text-slate-200">No rows in the table yet</p>
              <p className="max-w-md text-sm leading-relaxed text-slate-400">
                Paste ticket blocks above and press the amber Parse button. Or press "Load Sample Batch" to try a sample.
                A new batch replaces the table unless you switch to Append mode.
              </p>
            </div>
          )}

          <p className="text-xs leading-relaxed text-slate-500">
            Tip: scroll sideways to see all 15 columns. Every cell is editable and every edit saves on this device.
            "Copy Data" copies the data rows only, ready to paste below the header row.
          </p>
        </section>
          </div>
        ) : (
          <div role="tabpanel" id="panel-nap" aria-labelledby="tab-nap">
            <NapPanel mappings={mappings} onNotify={showToast} />
          </div>
        )}
      </main>

      <footer className="mx-auto max-w-[1600px] px-3 pb-8 text-xs text-slate-500 sm:px-5">
        <span className="font-bold text-slate-300">Developed by Jeremy</span>
        <span className="mx-1.5">·</span>
        Works offline after the first load. Data stays in this browser until you copy it.
      </footer>

      <SettingsDrawer
        open={settingsOpen}
        onClose={closeSettings}
        mappings={mappings}
        onMappingsChange={setMappings}
        shortcutsOn={shortcutsOn}
        onShortcutsChange={setShortcutsOn}
      />
      <Toast toast={toast} />
    </div>
  );
}
