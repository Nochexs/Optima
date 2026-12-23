interface SplashLoaderProps {
  statusText: string;
}

/** Uygulama açılışında güncelleme ve profil kontrolü sırasında gösterilen şık yükleme ekranı */
export function SplashLoader({ statusText }: SplashLoaderProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d10]">
      <div className="glass-card flex w-80 flex-col items-center gap-5 border border-white/10 px-8 py-9 text-center">
        {/* Minimalist dönen halka animasyonu */}
        <div className="relative flex h-14 w-14 items-center justify-center">
          <div className="absolute inset-0 rounded-full border-2 border-white/10" />
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-sky-400" />
          <span className="text-sm font-semibold tracking-tight text-white">O</span>
        </div>

        <div className="space-y-1">
          <h1 className="text-lg font-semibold tracking-tight text-white">Optima</h1>
          <p className="text-xs text-slate-400">{statusText}</p>
        </div>
      </div>
    </div>
  );
}
