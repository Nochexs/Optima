import { useState } from 'react';
import { Bug, Lightbulb, Send } from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
import { submitBugReport } from '../services/bugReportService';
import type { FeedbackType } from '../types';

interface FeedbackProps {
  osVersion: string;
  t: AppTranslations;
}

/** Ayrı Hata Bildir / Öneri Gönder ekranı */
export function Feedback({ osVersion, t }: FeedbackProps) {
  const [feedbackType, setFeedbackType] = useState<FeedbackType>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(
    null,
  );

  const isBug = feedbackType === 'bug';

  const handleTypeSwitch = (nextType: FeedbackType) => {
    setFeedbackType(nextType);
    setMessage(null);
  };

  const handleSubmit = async () => {
    setMessage(null);

    if (title.trim().length < 3) {
      setMessage({ text: t.feedback.validationTitle, ok: false });
      return;
    }
    if (description.trim().length < 5) {
      setMessage({ text: t.feedback.validationDesc, ok: false });
      return;
    }

    setSending(true);
    const res = await submitBugReport(title, description, feedbackType, osVersion);
    setSending(false);

    if (res.ok) {
      setTitle('');
      setDescription('');
      setMessage({
        text: isBug ? t.feedback.bugSuccess : t.feedback.suggestionSuccess,
        ok: true,
      });
    } else {
      setMessage({
        text: `${t.feedback.errorPrefix}: ${res.error}`,
        ok: false,
      });
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">{t.feedback.title}</h2>
        <p className="mt-1 text-sm text-slate-400">{t.feedback.subtitle}</p>
      </header>

      {/* Tür seçimi: Hata Bildir / Öneri Gönder */}
      <div className="inline-flex rounded-xl border border-white/10 bg-[#12151b] p-1 text-xs">
        <button
          type="button"
          onClick={() => handleTypeSwitch('bug')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 font-medium transition ${
            isBug
              ? 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
              : 'border border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Bug className="h-3.5 w-3.5" />
          <span>{t.feedback.tabBug}</span>
        </button>

        <button
          type="button"
          onClick={() => handleTypeSwitch('suggestion')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 font-medium transition ${
            !isBug
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
              : 'border border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          <span>{t.feedback.tabSuggestion}</span>
        </button>
      </div>

      {/* Seçilen türe göre dinamik form */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          {isBug ? (
            <Bug className="h-4 w-4 text-rose-400" />
          ) : (
            <Lightbulb className="h-4 w-4 text-sky-400" />
          )}
          <span>
            {isBug ? t.feedback.bugCardTitle : t.feedback.suggestionCardTitle}
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">
            {t.feedback.titleLabel}
          </label>
          <input
            type="text"
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              isBug
                ? t.feedback.bugTitlePlaceholder
                : t.feedback.suggestionTitlePlaceholder
            }
            className="w-full rounded-xl border border-white/10 bg-[#0b0d10] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400/50"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">
            {t.feedback.descLabel}
          </label>
          <textarea
            rows={5}
            maxLength={4000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              isBug
                ? t.feedback.bugDescPlaceholder
                : t.feedback.suggestionDescPlaceholder
            }
            className="w-full resize-none rounded-xl border border-white/10 bg-[#0b0d10] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400/50"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs">
            {message && (
              <span className={message.ok ? 'text-emerald-300' : 'text-amber-300'}>
                {message.text}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSubmit()}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
              isBug
                ? 'bg-rose-500/85 hover:bg-rose-500'
                : 'bg-sky-500/90 hover:bg-sky-500'
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            <span>
              {sending
                ? t.feedback.sending
                : isBug
                  ? t.feedback.submitBug
                  : t.feedback.submitSuggestion}
            </span>
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
