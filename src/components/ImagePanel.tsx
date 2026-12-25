import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ImageIcon, TrashIcon } from './icons';
import { recognizeTableImage } from '../lib/ocr';
import type { MappingEntry, TicketRow } from '../lib/types';

interface ImagePanelProps {
  mappings: MappingEntry[];
  onRows: (rows: TicketRow[], warnings: string[]) => void;
}

interface TablePreview {
  id: string;
  url: string;
  name: string;
  status: 'queued' | 'reading' | 'accepted' | 'rejected';
  note: string;
}

export default function ImagePanel({ mappings, onRows }: ImagePanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState<TablePreview[]>([]);
  const previewsRef = useRef<TablePreview[]>([]);
  previewsRef.current = previews;
  const cancelledRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      for (const item of previewsRef.current) URL.revokeObjectURL(item.url);
    };
  }, []);

  const updatePreview = useCallback((id: string, patch: Partial<TablePreview>) => {
    setPreviews((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const clearPreviews = useCallback(() => {
    for (const item of previewsRef.current) URL.revokeObjectURL(item.url);
    setPreviews([]);
  }, []);

  const removePreview = useCallback((id: string) => {
    cancelledRef.current.add(id);
    setPreviews((previous) => {
      const target = previous.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return previous.filter((item) => item.id !== id);
    });
    setError('');
  }, []);

  const processFiles = useCallback(
    async (selected: File[]) => {
      const images = selected.filter((file) => file.type.startsWith('image/'));
      if (images.length === 0) {
        setError('Paste or choose an image, such as a PNG or JPG screenshot.');
        return;
      }
      const acceptedFiles = images;
      const wrongType = selected.length - images.length;

      clearPreviews();
      cancelledRef.current.clear();
      const batch: TablePreview[] = acceptedFiles.map((file, index) => ({
        id: `${Date.now()}-${index}-${file.name}`,
        url: URL.createObjectURL(file),
        name: file.name || `Pasted picture ${index + 1}`,
        status: 'queued',
        note: '',
      }));
      setPreviews(batch);
      setBusy(true);
      setError(wrongType > 0 ? 'Some files are not images and were skipped.' : '');
      setStatus('Preparing picture…');
      setProgress(0);

      const allRows: TicketRow[] = [];
      const allWarnings: string[] = [];
      const rejected: string[] = [];

      try {
        for (let index = 0; index < acceptedFiles.length; index += 1) {
          const item = batch[index];
          updatePreview(item.id, { status: 'reading' });
          setStatus(`Preparing picture ${index + 1} of ${acceptedFiles.length}…`);
          setProgress(0);
          try {
            const result = await recognizeTableImage(acceptedFiles[index], mappings, (label, value) => {
              if (cancelledRef.current.has(item.id)) return;
              setStatus(`${label} (picture ${index + 1} of ${acceptedFiles.length})`);
              setProgress(value);
            });
            if (cancelledRef.current.has(item.id)) continue;
            if (result.rows.length === 0) {
              updatePreview(item.id, { status: 'rejected', note: 'Not a table picture. Rejected.' });
              rejected.push(item.name);
              continue;
            }
            updatePreview(item.id, {
              status: 'accepted',
              note: `${result.rows.length} ${result.rows.length === 1 ? 'row' : 'rows'} added.`,
            });
            allRows.push(...result.rows);
            allWarnings.push(...result.warnings);
          } catch (cause) {
            if (cancelledRef.current.has(item.id)) continue;
            console.error('OCR failed', cause);
            updatePreview(item.id, { status: 'rejected', note: 'Could not read this picture. Rejected.' });
            rejected.push(item.name);
          }
        }

        if (allRows.length > 0) {
          onRows(allRows, allWarnings);
        }
        if (rejected.length > 0) {
          const names = rejected.join(', ');
          setError(
            `${rejected.length} ${rejected.length === 1 ? 'picture is' : 'pictures are'} not a table picture and ${rejected.length === 1 ? 'was' : 'were'} rejected: ${names}. Use a clear screenshot of the ticket table (PNG or JPG).`
          );
        }
        if (allRows.length === 0 && rejected.length === 0) {
          setError('No ticket rows found in the pictures. Crop each picture to the table and try again.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearPreviews, mappings, onRows, updatePreview]
  );

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) void processFiles(files);
  };

  // Paste one or more screenshots with Ctrl+V (Cmd+V on Mac) from anywhere on the page.
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (busy) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) pasted.push(file);
        }
      }
      if (pasted.length === 0) return;
      event.preventDefault();
      void processFiles(pasted);
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [busy, processFiles]);

  const showPercent = busy && status !== 'Preparing picture…';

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
          On a Mac, press Cmd+V. You can paste anywhere on this page, or use the Upload button below. You can upload
          multiple table pictures at once. Pictures that are not a ticket table are rejected.
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            ref={inputRef}
            id="table-picture-input"
            type="file"
            accept="image/*"
            multiple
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

      {previews.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
            Table Pictures ({previews.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {previews.map((item) => (
              <figure
                key={item.id}
                className={`relative w-36 rounded-lg border p-1.5 ${
                  item.status === 'rejected'
                    ? 'border-rose-500/60 bg-rose-950/40'
                    : item.status === 'accepted'
                      ? 'border-emerald-500/50 bg-slate-900/70'
                      : 'border-slate-700 bg-slate-900/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => removePreview(item.id)}
                  title="Remove this picture"
                  aria-label={`Remove picture ${item.name}`}
                  className="absolute top-1 right-1 z-10 rounded-md border border-slate-600 bg-slate-950/90 p-1 text-rose-300 hover:bg-rose-900/80 hover:text-rose-100"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
                <img
                  src={item.url}
                  alt={`Table picture preview: ${item.name}`}
                  className="h-24 w-full rounded-md border border-slate-700 bg-slate-950 object-contain"
                />
                <figcaption className="mt-1">
                  <p className="truncate text-xs text-slate-200" title={item.name}>
                    {item.name}
                  </p>
                  <p
                    className={`text-[11px] ${
                      item.status === 'rejected'
                        ? 'text-rose-200'
                        : item.status === 'accepted'
                          ? 'text-emerald-200'
                          : 'text-slate-400'
                    }`}
                  >
                    {item.status === 'queued' && 'Waiting…'}
                    {item.status === 'reading' && 'Reading picture…'}
                    {item.status === 'accepted' && (item.note || 'Accepted.')}
                    {item.status === 'rejected' && (item.note || 'Rejected.')}
                  </p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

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
