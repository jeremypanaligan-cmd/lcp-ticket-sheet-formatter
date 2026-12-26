import { useEffect, useState } from 'react';
import { DEFAULT_MAPPINGS } from '../lib/defaults';
import { makeId } from '../lib/format';
import type { MappingEntry } from '../lib/types';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  mappings: MappingEntry[];
  onMappingsChange: (mappings: MappingEntry[]) => void;
  shortcutsOn: boolean;
  onShortcutsChange: (enabled: boolean) => void;
}

export default function SettingsDrawer({
  open,
  onClose,
  mappings,
  onMappingsChange,
  shortcutsOn,
  onShortcutsChange,
}: SettingsDrawerProps) {
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const prefixCounts = new Map<string, number>();
  for (const entry of mappings) {
    const key = entry.prefix.trim().toUpperCase();
    if (key) prefixCounts.set(key, (prefixCounts.get(key) ?? 0) + 1);
  }
  const isDuplicatePrefix = (prefix: string) => {
    const key = prefix.trim().toUpperCase();
    return key !== '' && (prefixCounts.get(key) ?? 0) > 1;
  };

  const updateMapping = (id: string, patch: Partial<MappingEntry>) => {
    onMappingsChange(mappings.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };
  const addMapping = () => {
    const id = makeId();
    setFocusId(id);
    onMappingsChange([...mappings, { id, prefix: '', province: '', area: '' }]);
  };
  const removeMapping = (id: string) => {
    onMappingsChange(mappings.filter((entry) => entry.id !== id));
  };
  const resetMappings = () => {
    onMappingsChange(DEFAULT_MAPPINGS.map((entry) => ({ ...entry })));
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <button type="button" className="absolute inset-0 cursor-default bg-black/70" onClick={onClose} aria-label="Close settings" tabIndex={-1} />

      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3">
          <h2 id="settings-title" className="text-base font-bold text-amber-300">
            Settings
          </h2>
          <button type="button" onClick={onClose} className="btn btn-ghost min-h-9 px-2.5" aria-label="Close settings">
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {/* Shortcut keys */}
          <section className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 sm:p-4" aria-labelledby="shortcuts-heading">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="shortcuts-heading" className="text-sm font-bold tracking-wide text-slate-100 uppercase">
                  Shortcut Keys
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  When on: press Enter in the Raw Ticket Blocks text box to parse right away (Shift+Enter makes a new
                  line). After a parse or a table picture is read, press Ctrl+C to copy the table data. Ctrl+C still
                  copies highlighted text when you select text.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={shortcutsOn}
                aria-label="Shortcut keys"
                onClick={() => onShortcutsChange(!shortcutsOn)}
                className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
                  shortcutsOn ? 'border-amber-400 bg-amber-400' : 'border-slate-600 bg-slate-800'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-slate-950 transition-all ${
                    shortcutsOn ? 'left-6' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
            <p className="mt-2 text-xs font-bold text-slate-300">
              Shortcut keys: {shortcutsOn ? 'ON' : 'OFF'}
            </p>
          </section>

          {/* Node-to-Area Mapping */}
          <section className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 sm:p-4" aria-labelledby="mapping-heading">
            <h3 id="mapping-heading" className="text-sm font-bold tracking-wide text-slate-100 uppercase">
              Node-to-Area Mapping
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              PROVINCE and AREA are filled from the ticket text or from the node code in this table. A node matches
              by exact prefix or by its leading characters (for example BGC005 or BGC). Unmatched nodes stay blank.
              Changes save automatically and apply to the next parse.
            </p>

            <div className="mt-3 grid grid-cols-[1fr_1.1fr_1.1fr_2.5rem] gap-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
              <span>Node prefix</span>
              <span>Province</span>
              <span>Area</span>
              <span className="sr-only">Remove</span>
            </div>

            <div className="mt-1 space-y-2">
              {mappings.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-700 px-3 py-2 text-xs text-slate-400">
                  No mappings yet. AREA stays blank unless the ticket states it.
                </p>
              )}
              {mappings.map((entry) => {
                const duplicate = isDuplicatePrefix(entry.prefix);
                return (
                  <div key={entry.id}>
                    <div className="grid grid-cols-[1fr_1.1fr_1.1fr_2.5rem] items-center gap-2">
                      <input
                        type="text"
                        value={entry.prefix}
                        autoFocus={entry.id === focusId}
                        onChange={(event) => updateMapping(entry.id, { prefix: event.target.value.toUpperCase() })}
                        placeholder="BGC005"
                        aria-label="Node prefix"
                        spellCheck={false}
                        autoComplete="off"
                        className={`field font-mono text-xs ${duplicate ? 'border-rose-400' : ''}`}
                      />
                      <input
                        type="text"
                        value={entry.province}
                        onChange={(event) => updateMapping(entry.id, { province: event.target.value.toUpperCase() })}
                        placeholder="BENGUET"
                        aria-label="Province for node prefix"
                        spellCheck={false}
                        autoComplete="off"
                        className="field font-mono text-xs"
                      />
                      <input
                        type="text"
                        value={entry.area}
                        onChange={(event) => updateMapping(entry.id, { area: event.target.value.toUpperCase() })}
                        placeholder="BAGUIO"
                        aria-label="Area for node prefix"
                        spellCheck={false}
                        autoComplete="off"
                        className="field font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeMapping(entry.id)}
                        className="btn btn-danger min-h-9 px-0 py-0 text-sm"
                        aria-label={`Remove mapping ${entry.prefix || 'new'}`}
                        title="Remove mapping"
                      >
                        ✕
                      </button>
                    </div>
                    {duplicate && <p className="mt-1 text-xs text-rose-300">Duplicate prefix. The first match wins.</p>}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={addMapping} className="btn btn-secondary">
                + Add mapping
              </button>
              <button type="button" onClick={resetMappings} className="btn btn-ghost border border-slate-700">
                Reset to defaults
              </button>
            </div>
          </section>

          <p className="pb-4 text-xs leading-relaxed text-slate-500">
            Table rows and mappings are saved in this browser only (localStorage).
          </p>
        </div>
      </div>
    </div>
  );
}
