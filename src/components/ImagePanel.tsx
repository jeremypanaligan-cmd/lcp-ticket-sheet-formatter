import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ImageIcon } from './icons';
import { recognizeTableImage } from '../lib/ocr';
import type { MappingEntry, TicketRow } from '../lib/types';

interface ImagePanelProps {
  mappings: MappingEntry[];
  onRows: (rows: TicketRow[], warnings: string[]) => void;
}

export default function ImagePanel({ mappings, onRows }: ImagePanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const processFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setError('Paste or choose an image, such as a PNG or JPG screenshot.');
        return;
      }
      setBusy(true);
      setError('');
      setStatus('Preparing picture…');
      setProgress(0);
      try {
        const result = await recognizeTableImage(file, mappings, (label, value) => {
          setStatus(label);
          setProgress(value);
        });
        if (result.rows.length === 0) {
          setError('No ticket rows found in the picture. Crop the picture to the table and try again.');
          return;
        }
        onRows(result.rows, result.warnings);
      } catch (cause) {
        console.error('OCR failed', cause);
        setError('Could not read the picture. Use a clear screenshot (PNG or JPG) and try again.');
      } finally {
        setBusy(false);
      }
    },
    [mappings, onRows]
  );

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void processFile(file);
  };

  // Paste a screenshot with Ctrl+V (Cmd+V on Mac) from anywhere on the page.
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

  const showPercent = busy && status === 'Reading picture…';

  return (
    <section className="card p-3 sm:p-4" aria-labelledby="image-heading">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="image-heading" className="text-sm font-bold tracking-wide text-amber-300 uppercase">
          2. Table Picture (OCR)
        </h2>
        <p className="text-xs text-slate-400">Reads the table screenshot on this device. Works offline.</p>
      </div>

      <div className="rounded-lg border border-dashed border-slate-600 bg-slate-950/60 px-3 py-3">
        <p className="text-sm font-semibold text-slate-200">
          Copy a screenshot of the table, then press{' '}
          <kbd className="rounded border border-slate-500 bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-100">Ctrl</kbd>
          {' + '}
          <kbd className="rounded border border-slate-500 bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-100">V</kbd>{' '}
          to paste it here.
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          On a Mac, press Cmd+V. You can paste anywhere on this page, or use the Upload button below.
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            ref={inputRef}
            id="table-picture-input"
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
            {busy ? 'Reading Picture…' : 'Upload Table Picture'}
          </button>
          <p className="text-xs leading-relaxed text-slate-400" aria-live="polite">
            {busy
              ? `${status}${showPercent ? ` ${Math.round(progress * 100)}%` : ''}`
              : 'Picture columns: TICKET ID, OLT PON PORT, LCP TAGGING, LATITUDE, LONGITUDE, AFFECTED SUBS, IM SUBS, DOWN TIME, STATUS.'}
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-sm text-rose-100">
          {error}
        </p>
      )}

      <p className="mt-2 text-xs leading-relaxed text-slate-400">
        The picture rows go into the table using the Replace / Append mode selected in section 1. Check the rows listed
        under "Parser notes" after the picture is read; you can edit any cell.
      </p>
    </section>
  );
}
