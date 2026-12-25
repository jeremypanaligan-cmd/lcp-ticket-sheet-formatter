import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ImageIcon, CheckIcon, CopyIcon } from './icons';
import TicketTable from './TicketTable';
import { copyTextToClipboard, rowsToMatrix, toTsv } from '../lib/export';
import { buildNapRow, parseNapManualEntry, type NapScanInfo } from '../lib/nap';
import { recognizeNapImage } from '../lib/napOcr';
import { loadRows, saveRows } from '../lib/storage';
import type { FieldKey, MappingEntry, ToastMessage, TicketRow } from '../lib/types';

interface NapPanelProps {
  mappings: MappingEntry[];
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

export default function NapPanel({ mappings, onNotify }: NapPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState<TicketRow[]>(() => loadRows('napRows'));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [pending, setPending] = useState<NapScanInfo | null>(null);
  const [pendingCode, setPendingCode] = useState('');
  const [pendingError, setPendingError] = useState('');
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    saveRows(rows, 'napRows');
  }, [rows]);
  useEffect(() => {
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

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

  const addScanRow = useCallback(
    (scan: NapScanInfo, source: 'picture' | 'manual') => {
      const result = buildNapRow(scan, scan.code, mappings, new Date());
      setRows((previous) => [...previous, result.row]);
      setNotes(result.warnings);
      setError('');
      onNotify(
        'ok',
        source === 'picture'
          ? `NAP picture read: ${result.row.referenceNumber} added.`
          : `NAP row ${result.row.referenceNumber} added: ${result.row.description}.`
      );
    },
    [mappings, onNotify]
  );

  const processFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setError('Choose an image file, such as a PNG or JPG photo of the NAP box.');
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = previewUrl;
      setPreview({ url: previewUrl, name: file.name || 'Pasted picture' });
      setBusy(true);
      setError('');
      setNotes([]);
      setPending(null);
      setPendingCode('');
      setPendingError('');
      setStatus('Preparing picture…');
      setProgress(0);
      try {
        const scan = await recognizeNapImage(file, mappings, (label, value) => {
          setStatus(label);
          setProgress(value);
        }, new Date());
        if (scan.code) {
          addScanRow(scan, 'picture');
        } else {
          setPending(scan);
          setNotes(['NAP CODE not identified from the picture. Type the NAP CODE below to add the row.']);
          onNotify('error', 'NAP CODE not identified. Type the NAP CODE to continue.');
        }
      } catch (cause) {
        console.error('NAP OCR failed', cause);
        setError('Could not read the picture. Use a clear photo of the NAP box and try again.');
      } finally {
        setBusy(false);
      }
    },
    [addScanRow, mappings, onNotify]
  );

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void processFile(file);
  };

  // Paste a NAP picture with Ctrl+V (Cmd+V on Mac) from anywhere on the page.
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (busy) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      let imageFile: File | null = null;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          imageFile = item.getAsFile();
          if (imageFile) break;
        }
      }
      if (!imageFile) return;
      event.preventDefault();
      void processFile(imageFile);
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [busy, processFile]);

  const handleManualAdd = () => {
    if (!pending) return;
    const entry = parseNapManualEntry(pendingCode);
    if (!entry) {
      setPendingError('Enter the NAP CODE, LP, and NP like BRI001 LP16 NP1-2 or UCP001 LP1 NP2.');
      return;
    }
    // A typed LP and NP override the values read from the picture.
    const merged: NapScanInfo = {
      ...pending,
      code: entry.code,
      lp: entry.lp || pending.lp,
      np: entry.np || pending.np,
    };
    addScanRow(merged, 'manual');
    setPending(null);
    setPendingCode('');
    setPendingError('');
  };

  const handleCancelPending = () => {
    setPending(null);
    setPendingCode('');
    setPendingError('');
    setNotes([]);
  };

  const handleUpdateCell = useCallback((id: string, key: FieldKey, value: string) => {
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, [key]: value } : row)));
  }, []);

  const handleDeleteRow = useCallback((id: string) => {
    setRows((previous) => previous.filter((row) => row.id !== id));
  }, []);

  const handleReset = () => {
    if (rows.length > 0 && !window.confirm('Clear all NAP table rows?')) return;
    setRows([]);
    setNotes([]);
    setPending(null);
    setPendingCode('');
    setPendingError('');
    setPreview(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    onNotify('info', 'NAP table cleared. Ready for a new NAP picture.');
  };

  const handleCopyData = async () => {
    if (rows.length === 0) {
      onNotify('error', 'There are no NAP rows to copy.');
      return;
    }
    const ok = await copyTextToClipboard(toTsv(rowsToMatrix(rows)));
    if (ok) {
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
      onNotify('ok', `Copied ${rows.length} NAP data ${rows.length === 1 ? 'row' : 'rows'}.`);
    } else {
      onNotify('error', 'Could not copy to the clipboard. Try again from a secure page (https or localhost).');
    }
  };

  const showPercent = busy && status !== 'Preparing picture…';

  return (
    <div className="space-y-4">
      <section className="card p-3 sm:p-4" aria-labelledby="nap-upload-heading">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="nap-upload-heading" className="text-sm font-bold tracking-wide text-amber-300 uppercase">
            NAP Picture Upload
          </h2>
          <p className="text-xs text-slate-400">Reads the NAP box photo on this device. Works offline.</p>
        </div>

        <div className="rounded-lg border border-dashed border-slate-600 bg-slate-950/60 px-3 py-3">
          <p className="text-sm font-semibold text-slate-200">
            Upload or paste a photo of the NAP box. The app reads the NAP CODE, LP number, NP number, and date stamp,
            then adds the row to the table below.
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-200">
            Copy a photo or screenshot, then press{' '}
            <kbd className="rounded border border-slate-500 bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-100">Ctrl</kbd>
            {' + '}
            <kbd className="rounded border border-slate-500 bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-100">V</kbd>{' '}
            to paste it here.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            On a Mac, press Cmd+V. You can paste anywhere on this page, or use the Upload button below.
            TICKET DESCRIPTION 2 uses the OLT code, LCP LP number, and NAP NP number, for example BRI001 LP16 NP1-2.
            If the NAP CODE cannot be identified from the picture, the app shows a warning and asks you to type the
            NAP CODE, LP, and NP as text.
          </p>

          {preview && (
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900/70 p-2">
              <img
                src={preview.url}
                alt="Uploaded or pasted NAP picture preview"
                className="h-28 w-28 shrink-0 rounded-md border border-slate-700 bg-slate-950 object-contain"
              />
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Current Picture</p>
                <p className="truncate text-sm text-slate-200">{preview.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Check that the NAP code, LP, and NP labels are clear. If OCR misses the code, read it from this
                  picture and type it below.
                </p>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={inputRef}
              id="nap-picture-input"
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={handleFile}
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="btn btn-primary w-full sm:w-auto sm:px-5"
            >
              <ImageIcon />
              {busy ? 'Reading NAP Picture…' : 'Upload NAP Picture'}
            </button>
            <p className="text-xs leading-relaxed text-slate-400" aria-live="polite">
              {busy
                ? `${status}${showPercent ? ` ${Math.round(progress * 100)}%` : ''}`
                : 'Accepted: PNG or JPG photo of the NAP box with the code, LP, and NP labels.'}
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-2 rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-sm text-rose-100">
            {error}
          </p>
        )}

        {pending && (
          <div role="alert" className="mt-3 rounded-lg border border-amber-500/60 bg-amber-950/40 p-3">
            <p className="text-sm font-bold text-amber-200">NAP CODE not identified from the picture</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-100">
              Type the NAP CODE, LP, and NP as text to add this row. Use the same format as TICKET DESCRIPTION 2,
              for example BRI001 LP16 NP1-2 or UCP001 LP1 NP2. A bare NAP code also works. The date stamp comes from
              the picture when available. You can edit every cell in the table after the row is added.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label htmlFor="nap-code-input" className="block text-[11px] font-bold tracking-wide text-amber-200 uppercase">
                  NAP CODE, LP, NP
                </label>
                <input
                  id="nap-code-input"
                  type="text"
                  value={pendingCode}
                  onChange={(event) => {
                    setPendingCode(event.target.value.toUpperCase());
                    setPendingError('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleManualAdd();
                  }}
                  placeholder="BRI001 LP16 NP1-2"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="characters"
                  aria-invalid={pendingError !== ''}
                  className="field mt-1 font-mono text-sm"
                />
              </div>
              <button type="button" onClick={handleManualAdd} className="btn btn-primary sm:px-5">
                Add Row
              </button>
              <button type="button" onClick={handleCancelPending} className="btn btn-ghost border border-slate-700">
                Cancel
              </button>
            </div>
            <p className="mt-1 text-xs text-amber-200/80">
              Format: CODE LPn NPn or CODE LPn NPn-n, for example BRI001 LP16 NP1-2 or UCP001 LP1 NP2.
            </p>
            {pendingError && (
              <p role="alert" className="mt-1 text-xs font-semibold text-rose-200">
                {pendingError}
              </p>
            )}
          </div>
        )}
      </section>

      <section aria-label="NAP parsed table" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-bold tracking-wide text-slate-300 uppercase">
            NAP Parsed Table
            <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 font-mono text-xs text-amber-300">{rows.length}</span>
          </h2>
          <button
            type="button"
            onClick={() => void handleCopyData()}
            disabled={rows.length === 0}
            className="btn btn-accent"
            title="Copy all NAP data rows to the clipboard."
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
            {copied ? 'Copied!' : 'Copy Data'}
          </button>
          <button type="button" onClick={handleReset} className="btn btn-danger">
            Reset / New Batch
          </button>
        </div>

        {notes.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-sm text-amber-100">
            <span className="font-bold">Parser notes:</span> {notes.join(' ')}
          </div>
        )}

        {rows.length > 0 ? (
          <TicketTable rows={rows} duplicateRefs={duplicateRefs} onUpdate={handleUpdateCell} onDelete={handleDeleteRow} />
        ) : (
          <div className="card flex flex-col items-center justify-center gap-2 p-8 text-center">
            <p className="text-base font-bold text-slate-200">No NAP rows in the table yet</p>
            <p className="max-w-md text-sm leading-relaxed text-slate-400">
              Upload a NAP picture above. Each picture adds one NAP row. If the NAP CODE is not identified, the app
              asks you to type the NAP CODE before the row is added.
            </p>
          </div>
        )}

        <p className="text-xs leading-relaxed text-slate-500">
          NAP rows use FACILITY NAP, REFERENCE NUMBER FOC-YYYY-MM-DD-0000001 (increases by 1 for each row on the same
          date), SA/NSA SA, TROUBLE NAP NO POWER, and REPORTED BY GNOC. "Copy Data" copies the NAP data rows only.
        </p>
      </section>
    </div>
  );
}
