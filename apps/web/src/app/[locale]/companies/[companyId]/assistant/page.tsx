'use client';

import {
  type AnswerCard,
  type AssistantReply,
  assistantReplySchema,
  type Company,
  MAX_QUESTION_LENGTH,
  type ReportIntent,
  transcriptSchema,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { Mic, SendHorizontal, Square } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Alert, Input } from '@/components/ui/form-controls';
import { sendAudio, write } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { EntryDialog } from '../journal/entry-dialog';
import { AnswerView, usePeriodText } from './answer-view';
import { SourcesDialog } from './sources-dialog';
import { useRecorder } from './use-recorder';
import { useSpeech } from './use-speech';

const EXAMPLES = ['example1', 'example2', 'example3', 'example4'] as const;

export default function AssistantPage() {
  return <CompanyScreen>{(company) => <Assistant company={company} />}</CompanyScreen>;
}

interface Turn {
  id: string;
  question: string;
  reply: AssistantReply;
}
interface Request {
  /** Ekranda görünen soru; seçenek düğmesinde düğmenin yazısı. */
  question: string;
  intent?: ReportIntent;
  spoken?: boolean;
}

/** Konuşma yalnızca bu sayfada durur; sayfa kapanınca silinir ve sunucuda tutulmaz. */
function Assistant({ company }: { company: Company }) {
  const t = useTranslations('Assistant');
  const locale = useLocale();
  const period = usePeriodText();
  const speech = useSpeech(locale);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [readAloud, setReadAloud] = useState(true);
  const [notHeard, setNotHeard] = useState(false);
  const [sources, setSources] = useState<ReportIntent>();
  const [entryId, setEntryId] = useState<string>();
  const end = useRef<HTMLDivElement>(null);
  const base = `/companies/${company.id}/assistant`;

  const spokenText = (card: AnswerCard) =>
    [
      `${card.title}, ${period(card)}.`,
      ...card.figures
        .filter(({ main }) => main)
        .map(({ label, amount }) => `${label}: ${formatMoney(amount, card.currency, locale)}.`),
    ].join(' ');

  const ask = useMutation({
    mutationFn: ({ question, intent }: Request) =>
      intent
        ? write('POST', `${base}/run`, { intent, locale }, assistantReplySchema)
        : write('POST', `${base}/ask`, { question, locale }, assistantReplySchema),
    onSuccess: (reply, { question, spoken }) => {
      const id = crypto.randomUUID();
      setTurns((current) => [...current, { id, question, reply }]);
      setText('');
      if (!spoken || !readAloud) return;
      speech.speak(id, reply.kind === 'answer' ? spokenText(reply.card) : t(reply.reason));
    },
  });
  const transcribe = useMutation({
    mutationFn: (audio: Blob) =>
      sendAudio(`${base}/transcribe?locale=${locale}`, audio, transcriptSchema),
    onSuccess: ({ text: heard }) => {
      const question = heard.slice(0, MAX_QUESTION_LENGTH).trim();
      if (question.length < 2) return setNotHeard(true);
      // Yanıt gelmezse duyulan metin kutuda kalır ve düzeltilebilir.
      setText(question);
      ask.mutate({ question, spoken: true });
    },
  });
  const recorder = useRecorder((audio) => transcribe.mutate(audio));
  const recording = recorder.seconds !== null;
  const busy = ask.isPending || transcribe.isPending;

  useEffect(() => {
    if (turns.length > 0) end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns.length]);

  const submit = (request: Request) => {
    if (busy || recording) return;
    speech.stop();
    setNotHeard(false);
    transcribe.reset();
    ask.mutate(request);
  };
  const toggleRecording = () => {
    if (recording) return recorder.stop();
    speech.stop();
    setNotHeard(false);
    ask.reset();
    transcribe.reset();
    void recorder.start();
  };

  return (
    <section className="max-w-3xl space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {turns.length === 0 && (
        <div className="panel space-y-3 p-4 sm:p-5">
          <h2 className="section-title">{t('examples')}</h2>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((key) => (
              <Button
                key={key}
                size="sm"
                variant="outline"
                className="h-auto min-h-9 py-1.5 text-left whitespace-normal"
                disabled={busy || recording}
                onClick={() => submit({ question: t(key) })}
              >
                {t(key)}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">{t('exampleCard')}</p>
        </div>
      )}
      <ol aria-live="polite" className="space-y-6">
        {turns.map(({ id, question, reply }) => (
          <li key={id} className="space-y-3">
            <p className="ml-auto w-fit max-w-[85%] rounded-xl bg-accent px-4 py-2 break-words text-accent-foreground">
              {question}
            </p>
            {reply.kind === 'answer' ? (
              <AnswerView
                card={reply.card}
                ignored={reply.ignored}
                speaking={speech.speaking === id}
                onListen={
                  speech.available
                    ? () =>
                        speech.speaking === id
                          ? speech.stop()
                          : speech.speak(id, spokenText(reply.card))
                    : undefined
                }
                onSources={() => setSources(reply.card.intent)}
              />
            ) : (
              <div className="panel space-y-3 p-4 sm:p-5">
                <p>{t(reply.reason)}</p>
                {reply.kind === 'clarify' && reply.options.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {reply.options.map(({ label, intent }) => (
                      <Button
                        key={JSON.stringify(intent)}
                        size="sm"
                        variant="outline"
                        className="h-auto min-h-9 py-1.5 text-left whitespace-normal"
                        disabled={busy || recording}
                        onClick={() => submit({ question: label, intent })}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const question = text.trim();
          if (question.length >= 2) submit({ question });
        }}
      >
        <div className="flex gap-2">
          <Input
            aria-label={t('question')}
            placeholder={t('placeholder')}
            value={text}
            maxLength={MAX_QUESTION_LENGTH}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={t(recording ? 'stop' : 'record')}
            title={t(recording ? 'stop' : 'record')}
            aria-pressed={recording}
            disabled={busy}
            onClick={toggleRecording}
          >
            {recording ? <Square aria-hidden /> : <Mic aria-hidden />}
          </Button>
          <Button type="submit" disabled={busy || recording || text.trim().length < 2}>
            <SendHorizontal aria-hidden />
            <span className="max-sm:sr-only">{t('send')}</span>
          </Button>
        </div>
        {(recording || busy) && (
          <p role="status" className="text-sm font-medium">
            {recording
              ? t('recording', { seconds: recorder.seconds ?? 0 })
              : t(transcribe.isPending ? 'transcribing' : 'thinking')}
          </p>
        )}
        {recorder.error && <Alert tone="warning">{t(recorder.error)}</Alert>}
        {notHeard && <Alert tone="warning">{t('notHeard')}</Alert>}
        <ErrorAlert error={ask.error ?? transcribe.error} />
        <p className="text-sm text-muted-foreground">{t('voiceNote')}</p>
        {speech.available ? (
          <label className="flex w-fit items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={readAloud}
              onChange={(event) => setReadAloud(event.target.checked)}
            />
            {t('readAuto')}
          </label>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noVoice')}</p>
        )}
      </form>
      <div ref={end} />
      {sources && !entryId && (
        <SourcesDialog
          company={company}
          intent={sources}
          onOpenEntry={setEntryId}
          onClose={() => setSources(undefined)}
        />
      )}
      {entryId && (
        <EntryDialog
          key={entryId}
          company={company}
          id={entryId}
          onOpen={setEntryId}
          // Kaynaklar onaylı fişlerdir; taslak düzenleme bu ekranda açılmaz.
          onEdit={() => setEntryId(undefined)}
          onClose={() => setEntryId(undefined)}
        />
      )}
    </section>
  );
}
