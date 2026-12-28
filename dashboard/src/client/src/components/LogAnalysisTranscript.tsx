import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLogAnalysis } from './LogAnalysisContext';
import { later } from '../utils/later';
import { LogAnalysisFollowupSuggestions } from './LogAnalysisFollowupSuggestions';
import { LOCALE, statusLabel, Lserver } from '../L';

const LogAnalysisMarkdown = later<{ content?: string | null }>(() => import('./LogAnalysisMarkdown').then(m => ({ default: m.LogAnalysisMarkdown })));

export const LogAnalysisSnapshotPreview: React.FC = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  const info = state.snapshotInfo;
  const notes = Array.from(new Set([...(info?.warnings || []), ...(info?.snapshot.notes || [])]));
  return <div className="mt-4">
    {state.loadingSnapshot && <p role="status">{t('logAnalysis.loadingSnapshot')}</p>}
    {state.snapshotError && <div role="alert" className="note note-bad">
      <p>{Lserver(state.snapshotError)}</p><button type="button" className="btn btn-sm mt-2" onClick={() => void state.newAnalysis()}>{t('logAnalysis.retry')}</button>
    </div>}
    {info && <details className="text-subtle">
      <summary className="cursor-pointer">
        <span className="font-semibold text-ink">{t('logAnalysis.snapshotTitle')}</span>
        {' · '}{t('logAnalysis.snapshotSummary', { count: info.snapshot.logs.length, redactions: info.redactionCount })}
      </summary>
      <p className="mt-2 mb-2">
        {t(info.snapshot.source === 'remote' ? 'logAnalysis.remoteSource' : 'logAnalysis.localSource')}
        {info.snapshot.status ? ` · ${statusLabel(info.snapshot.status)}` : ''}
        {typeof info.snapshot.restarts === 'number' ? ` · ${t('logAnalysis.restarts', { count: info.snapshot.restarts })}` : ''}
      </p>
      <p className="mb-2 text-subtle">{t('logAnalysis.snapshotScope')}</p>
      {info.truncated && <p className="mb-2">{t('logAnalysis.truncated')}</p>}
      {notes.map(note => <p key={note} className="mb-2">{Lserver(note)}</p>)}
      {info.snapshot.logs.length === 0 ? <p>{t('logAnalysis.emptySnapshot')}</p> : <>
        <p className="mt-2">{t('logAnalysis.preview')}</p>
        <pre aria-label={t('logAnalysis.preview')} className="term max-h-60 m-0 mt-2">{info.snapshot.logs.map((line, index) => `${index + 1}. [${line.stream}] ${line.message}`).join('\n')}</pre>
      </>}
    </details>}
  </div>;
};

export const LogAnalysisTranscript: React.FC = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  const messages = state.conversation?.messages || [];
  if (!messages.length) return null;
  return <section aria-label={t('logAnalysis.transcript')} className="mt-4 space-y-6">
    <h3 className="text-sm m-0">{t('logAnalysis.transcript')}</h3>
    {messages.map(message => <div key={message.id} className="flex flex-col gap-3">
      <article aria-label={t('logAnalysis.you')} className="self-end max-w-[85%] min-w-0 rounded-lg bg-accent/15 px-4 py-3">
        <p className="font-semibold mb-1">{t('logAnalysis.you')}</p>
        <p className="whitespace-pre-wrap break-words">{message.question}</p>
      </article>
      <article aria-label={t('logAnalysis.assistant')} className="w-full min-w-0 rounded-lg bg-inset border border-line px-4 py-3">
        <p className="mb-2"><span className="font-semibold">{t('logAnalysis.assistant')}</span>
          {' · '}<span className="text-subtle">{state.providers.find(provider => provider.id === message.provider)?.name || message.provider}</span></p>
        <p role="status" aria-live="polite" className={message.status === 'completed' ? 'sr-only' : undefined}>{t(`logAnalysis.status.${message.status}`)}</p>
        {message.error && message.status !== 'cancelled' && <p role="alert" className="text-bad">{Lserver(message.error)}</p>}
        {message.result && <LogAnalysisMarkdown content={message.result.analysis} />}
        <LogAnalysisFollowupSuggestions message={message} />
        <details className="mt-3 text-subtle">
          <summary className="cursor-pointer">{t('logAnalysis.responseDetails')}</summary>
          <p className="mt-2">{message.model ? `${message.model} · ` : ''}<time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString(LOCALE)}</time></p>
          {message.status === 'completed' && <p>{t(`logAnalysis.status.${message.status}`)}</p>}
          {message.result && <>
            <p>{t('logAnalysis.resultSummary', { count: message.result.lineCount, redactions: (state.conversation?.redactionCount || 0) + message.result.redactionCount })}</p>
            {(message.result.truncated || state.conversation?.truncated) && <p>{t('logAnalysis.truncated')}</p>}
            {message.result.warnings?.map(warning => <p key={warning}>{Lserver(warning)}</p>)}
            <p>{t('logAnalysis.advisory')}</p>
          </>}
        </details>
      </article>
    </div>)}
  </section>;
};
