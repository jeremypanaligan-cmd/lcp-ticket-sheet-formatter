import type { ToastMessage } from '../lib/types';

const STYLES: Record<ToastMessage['kind'], string> = {
  ok: 'border-emerald-400/60 bg-emerald-950/95 text-emerald-100',
  error: 'border-rose-400/60 bg-rose-950/95 text-rose-100',
  info: 'border-amber-400/60 bg-slate-900/95 text-amber-100',
};

export default function Toast({ toast }: { toast: ToastMessage | null }) {
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed bottom-4 left-1/2 z-[80] w-max max-w-[92vw] -translate-x-1/2 rounded-xl border px-4 py-3 text-sm font-semibold shadow-2xl ${STYLES[toast.kind]}`}
    >
      {toast.text}
    </div>
  );
}
