import { Check, ShieldCheck, X } from 'lucide-react';
import type { AppTranslations } from '../i18n/translations';

interface ConsentModalProps {
  busy: boolean;
  t: AppTranslations;
  onAccept: () => void;
  onDecline: () => void;
}

/** İlk açılışta hangi verilerin paylaşıldığını şeffafça açıklayan onay penceresi */
export function ConsentModal({
  busy,
  t,
  onAccept,
  onDecline,
}: ConsentModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="glass-card w-full max-w-lg border border-white/15 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">{t.consent.title}</h2>
            <p className="text-xs text-slate-400">{t.consent.subtitle}</p>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-300">
          {t.consent.body}
        </p>

        {/* Paylaşılan ve paylaşılmayan verilerin açık listesi */}
        <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs">
          <div>
            <p className="mb-1.5 font-medium text-emerald-300">
              {t.consent.sharedTitle}
            </p>
            <ul className="space-y-1 text-slate-300">
              {t.consent.sharedFields.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-white/10 pt-2.5">
            <p className="mb-1.5 font-medium text-rose-300">
              {t.consent.neverTitle}
            </p>
            <ul className="space-y-1 text-slate-400">
              {t.consent.neverFields.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400/80" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-3 text-[11px] text-slate-500">
          {t.consent.footerPrefix}{' '}
          <strong className="text-slate-400">{t.consent.footerHighlight}</strong>{' '}
          {t.consent.footerSuffix}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            {t.consent.decline}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="rounded-xl bg-sky-500/90 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? t.consent.saving : t.consent.accept}
          </button>
        </div>
      </div>
    </div>
  );
}
