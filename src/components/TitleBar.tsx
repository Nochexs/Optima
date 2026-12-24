import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Square, Copy, X } from 'lucide-react';
import type { AppTranslations } from '../i18n/translations';

interface TitleBarProps {
  title?: string;
  t: AppTranslations;
}

/** Windows varsayılan başlık çubuğunun yerine geçen koyu temalı özel pencere kontrol çubuğu */
export function TitleBar({ title = 'Optima', t }: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const isTauri =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  useEffect(() => {
    if (!isTauri) return;
    const appWindow = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    appWindow
      .isMaximized()
      .then((val) => {
        if (!cancelled) setIsMaximized(val);
      })
      .catch(() => {});

    appWindow
      .onResized(() => {
        appWindow
          .isMaximized()
          .then((val) => {
            if (!cancelled) setIsMaximized(val);
          })
          .catch(() => {});
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [isTauri]);

  const handleMinimize = () => {
    if (!isTauri) return;
    void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = () => {
    if (!isTauri) return;
    void getCurrentWindow().toggleMaximize();
  };

  const handleClose = () => {
    if (!isTauri) return;
    void getCurrentWindow().close();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleToggleMaximize}
      className="flex h-9 shrink-0 select-none items-center justify-between border-b border-white/10 bg-[#0b0d10]/95 pl-4 backdrop-blur-xl"
    >
      <div
        data-tauri-drag-region
        className="flex items-center gap-2 text-xs font-medium tracking-wide text-slate-300"
      >
        <span
          data-tauri-drag-region
          className="inline-block h-2 w-2 rounded-full bg-sky-400"
        />
        <span data-tauri-drag-region>{title}</span>
      </div>

      <div className="flex h-full items-center">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label={t.titleBar.minimize}
          className="flex h-full w-11 items-center justify-center text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleToggleMaximize}
          aria-label={isMaximized ? t.titleBar.restore : t.titleBar.maximize}
          className="flex h-full w-11 items-center justify-center text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          {isMaximized ? (
            <Copy className="h-3 w-3" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>

        <button
          type="button"
          onClick={handleClose}
          aria-label={t.titleBar.close}
          className="flex h-full w-11 items-center justify-center text-slate-400 transition hover:bg-rose-500/85 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
