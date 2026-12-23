import { Monitor } from 'lucide-react';

interface ShortcutModalProps {
  busy: boolean;
  error?: string;
  onAccept: () => void;
  onDecline: () => void;
}

/** İlk açılışta masaüstüne kısayol oluşturma onayı soran koyu temalı cam efektli pencere */
export function ShortcutModal({
  busy,
  error,
  onAccept,
  onDecline,
}: ShortcutModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="glass-card w-full max-w-md border border-white/15 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <Monitor className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">
              Masaüstü Kısayolu Oluştur
            </h2>
            <p className="text-xs text-slate-400">Hızlı erişim tercihi</p>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-300">
          Optima&apos;ya hızlıca ulaşabilmek için masaüstüne{' '}
          <strong className="text-white">Optima</strong> kısayolu oluşturulsun mu?
          &ldquo;Hayır&rdquo; derseniz bu soru bir daha sorulmaz.
        </p>

        {error && (
          <div className="mt-3 rounded-xl border border-rose-400/25 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            Hayır, Bir Daha Sorma
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="rounded-xl bg-sky-500/90 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? 'Oluşturuluyor...' : 'Evet, Oluştur'}
          </button>
        </div>
      </div>
    </div>
  );
}
