import { ShieldCheck } from 'lucide-react';

interface ConsentModalProps {
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

/** İlk açılışta anonim donanım telemetrisi ve eksik donanım bildirimi onayı isteyen pencere */
export function ConsentModal({ busy, onAccept, onDecline }: ConsentModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="glass-card w-full max-w-md border border-white/15 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">
              Anonim Donanım Paylaşımı
            </h2>
            <p className="text-xs text-slate-400">İlk kurulum tercihi</p>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-300">
          Optima&apos;nın donanım uyumluluğunu geliştirmesine yardımcı olmak için yalnızca
          anonim sistem özeti (işletim sistemi, CPU, GPU, toplam RAM ve uygulama sürümü)
          paylaşmak ister misiniz?
        </p>

        <ul className="mt-3 space-y-1.5 rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-400">
          <li>• Kişisel dosya, kullanıcı adı veya IP kaydı gönderilmez.</li>
          <li>• Katalogda olmayan CPU/GPU modelleri anonim olarak bildirilebilir.</li>
          <li>• Bu tercihi istediğiniz zaman Ayarlar ekranından değiştirebilirsiniz.</li>
        </ul>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            Hayır, Gönderme
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="rounded-xl bg-sky-500/90 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? 'Kaydediliyor...' : 'İzin Ver ve Devam Et'}
          </button>
        </div>
      </div>
    </div>
  );
}
