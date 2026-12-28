import React from 'react';
import { useTranslation } from 'react-i18next';
import { XMarkIcon, ArrowPathIcon, ChevronDownIcon } from '@heroicons/react/24/outline';
import { useLogAnalysis } from './LogAnalysisContext';
import { requiresCloudConsent, usableModels } from './logAnalysisModels';
import { LogAnalysisSnapshotPreview, LogAnalysisTranscript } from './LogAnalysisTranscript';
import { LOCALE, Lserver } from '../L';

const fieldClass = 'w-full';
const providerNames: Record<string, string> = {
  ollama: 'Ollama', claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor CLI', copilot: 'GitHub Copilot CLI',
};
const providerIds = Object.keys(providerNames);
const MAX_MODEL_LENGTH = 128;
const MAX_QUESTION_LENGTH = 4000;

export const LogAnalysisContent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { visible } = useLogAnalysis();
  return <div className={visible ? 'lg:me-[min(42vw,34rem)]' : ''}>{children}</div>;
};

const ProviderControls = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  const provider = state.providers.find(item => item.id === state.selection.providerId);
  const models = usableModels(provider);
  const disabled = state.busy || state.running;
  return <>
    <div className="grid gap-3">
      <label>
        <span className="label">{t('logAnalysis.provider')}</span>
        <select aria-label={t('logAnalysis.provider')} className={fieldClass} value={state.selection.providerId}
          disabled={state.loadingProviders || disabled} onChange={event => state.selectProvider(event.target.value)}>
          {state.providers.length === 0 && <option value="">{t(state.loadingProviders ? 'logAnalysis.detecting' : 'logAnalysis.noProviders')}</option>}
          {state.providers.map(item => <option value={item.id} key={item.id}>{item.name}{item.id === 'ollama' ? '' : ` · ${t(item.kind === 'local' ? 'logAnalysis.local' : 'logAnalysis.cloud')}`}{!item.available ? ` · ${t('logAnalysis.unavailable')}` : ''}</option>)}
        </select>
      </label>
      {provider?.id === 'ollama' ? <label>
        <span className="label">{t('logAnalysis.model')}</span>
        <select aria-label={t('logAnalysis.model')} className={fieldClass} value={state.selection.model} disabled={disabled || models.length === 0}
          onChange={event => state.selectModel(event.target.value)}>
          {models.length === 0 && <option value="">{t('logAnalysis.noModels')}</option>}
          {models.map(model => <option value={model.name} key={model.name}>{model.name} · {t(model.kind === 'cloud' ? 'logAnalysis.cloud' : 'logAnalysis.local')}</option>)}
        </select>
      </label> : provider && <label>
        <span className="label">{t('logAnalysis.cloudModel')}</span>
        <input aria-label={t('logAnalysis.cloudModel')} className={fieldClass} value={state.selection.model} disabled={disabled}
          maxLength={MAX_MODEL_LENGTH} placeholder={t('logAnalysis.providerDefault')} onChange={event => state.selectModel(event.target.value)} />
        <span className="block mt-1 text-subtle">{t('logAnalysis.modelHelp')}</span>
      </label>}
      <button type="button" disabled={state.loadingProviders || disabled} onClick={() => void state.refreshProviders()}
        className="btn"><ArrowPathIcon />{t('logAnalysis.refreshProviders')}</button>
    </div>
    {provider?.reason && <p className="mt-2 text-subtle">{Lserver(provider.reason)}</p>}
    {provider && <details className="mt-3 text-subtle">
      <summary className="cursor-pointer">{t('logAnalysis.setupDetails')}</summary>
      {providerIds.includes(provider.id) && <p className="mt-2">{t(`logAnalysis.setup.${provider.id}`)}</p>}
      <p>{t('logAnalysis.serverMachine')}</p>
    </details>}
    {!state.loadingProviders && !state.providers.some(item => item.available) && <div className="mt-2 text-subtle">
      <p>{t('logAnalysis.noProviderHelp')}</p>
      <details><summary className="cursor-pointer">{t('logAnalysis.setupTitle')}</summary>
        <ul className="ps-5 mt-2">{providerIds.map(id => <li key={id}>{providerNames[id]}: {t(`logAnalysis.setup.${id}`)}</li>)}</ul>
      </details>
    </div>}
  </>;
};

const CloudSharing = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  const provider = state.providers.find(item => item.id === state.selection.providerId);
  if (!requiresCloudConsent(provider, state.selection.model)) return null;
  return <div className="mt-3 text-subtle">
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={state.allowCloud} disabled={state.busy || state.running} className="mt-1"
          onChange={event => state.setAllowCloud(event.target.checked)} />
        <span>{t('logAnalysis.shareWithProvider', { provider: provider?.name })}</span>
      </label>
      <details className="mt-1">
        <summary className="cursor-pointer">{t('logAnalysis.sharingDetails')}</summary>
        <p className="mt-2">{t('logAnalysis.cloudNotice', { provider: provider?.name })}</p>
      </details>
  </div>;
};

const ConversationHistory = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  return <details className="border-t border-line">
    <summary className="cursor-pointer py-2 font-semibold">{t('logAnalysis.history')}</summary>
    <div className="flex flex-wrap gap-2 mt-2">
      <button type="button" disabled={state.busy || state.loadingHistory} className="btn btn-sm" onClick={() => void state.refreshHistory()}>{t('logAnalysis.refreshHistory')}</button>
    </div>
    {state.loadingHistory && <p role="status">{t('logAnalysis.loadingHistory')}</p>}
    {state.historyError && <p role="alert" className="text-bad">{Lserver(state.historyError)}</p>}
    {!state.loadingHistory && !state.history.length && <p className="mt-2 text-subtle">{t('logAnalysis.noHistory')}</p>}
    <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
      {state.history.map(item => <li key={item.id}><button type="button" className="btn w-full !justify-start" disabled={state.busy}
        aria-current={state.conversation?.id === item.id ? 'true' : undefined} onClick={() => void state.reopenConversation(item.id)}>
        {item.processName} · <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString(LOCALE)}</time>
      </button></li>)}
    </ul>
    {state.nextCursor && <button type="button" disabled={state.loadingHistory || state.busy} className="btn btn-sm mt-2"
      onClick={() => void state.refreshHistory(true)}>{t('logAnalysis.loadMore')}</button>}
  </details>;
};

export const LogAnalysisSidebar: React.FC = () => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  const provider = state.providers.find(item => item.id === state.selection.providerId);
  const providerSummary = provider ? `${provider.name}${state.selection.model ? ` · ${state.selection.model}` : ''}` : t(state.loadingProviders ? 'logAnalysis.detecting' : 'logAnalysis.noProviders');
  if (!state.visible) return null;
  return <aside aria-labelledby="log-analysis-title" aria-describedby="log-analysis-description"
    className="fixed z-[55] end-0 bottom-0 top-[3.25rem] sm:top-14 w-full lg:w-[min(42vw,34rem)] flex flex-col bg-surface text-ink text-sm border-s border-line">
    <div className="flex items-center gap-2 px-4 py-3 bg-side border-b border-line">
      <div className="flex-1 min-w-0">
        <h2 id="log-analysis-title" className="text-base m-0">{t('logAnalysis.title')}</h2>
        {state.target && <p className="truncate text-xs text-subtle" title={`${state.target.processName || state.target.processId}${state.target.connectionId ? ` · ${state.target.connectionId}` : ''}`}>
          {state.target.processName || state.target.processId}{state.target.connectionId ? ` · ${state.target.connectionId}` : ''}
        </p>}
      </div>
      <button type="button" disabled={state.busy} className="btn btn-sm" onClick={() => void state.newAnalysis()}>{t('logAnalysis.newAnalysis')}</button>
      <button type="button" aria-label={t('logAnalysis.close')} onClick={state.hideAnalysis} className="btn-icon"><XMarkIcon /></button>
    </div>
    <div className="px-4 pb-4 overflow-auto flex-1 min-h-0">
      <p id="log-analysis-description" className="sr-only">{t('logAnalysis.description')}</p>
      <details className="group border-b border-line" aria-label={t('logAnalysis.settings')}>
        <summary className="flex cursor-pointer items-center justify-between gap-2 py-3">
          <span className="shrink-0 font-semibold">{t('logAnalysis.settings')}</span>
          <span className="min-w-0 truncate text-xs text-subtle" title={providerSummary}>{providerSummary}</span>
          <ChevronDownIcon className="h-4 w-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="pb-4"><ProviderControls /></div>
      </details>
      {state.providerError && <p role="alert" className="mt-2 text-bad">{Lserver(state.providerError)}</p>}
      <ConversationHistory />
      <CloudSharing />
      <LogAnalysisSnapshotPreview />
      <LogAnalysisTranscript />
      {!state.conversation?.messages.length && !state.loadingSnapshot && <p className="py-6 text-subtle">{t('logAnalysis.emptyChat')}</p>}
    </div>
    <form onSubmit={event => { event.preventDefault(); void state.analyze(); }} className="px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-side border-t border-line">
      <label className="block mb-2">
        <span className="label">{t(state.conversation?.messages.length ? 'logAnalysis.followup' : 'logAnalysis.question')}</span>
        <textarea aria-label={t(state.conversation?.messages.length ? 'logAnalysis.followup' : 'logAnalysis.question')} rows={2} maxLength={MAX_QUESTION_LENGTH}
          className="w-full resize-y" value={state.question} disabled={state.busy || state.running}
          placeholder={t('logAnalysis.questionPlaceholder')} onChange={event => state.setQuestion(event.target.value)} />
      </label>
      {state.analysisError && <p role="alert" className="text-bad mb-2">{Lserver(state.analysisError)} {t('logAnalysis.retryAnalysis')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subtle">{t('logAnalysis.savedNotice')}</span>
        {state.running ? <button type="button" disabled={state.busy} className="btn btn-sm" onClick={() => void state.cancelAnalysis()}>{t('logAnalysis.cancel')}</button>
          : <button type="submit" disabled={!state.ready} className="btn-primary">{t(state.busy ? 'logAnalysis.saving' : state.conversation?.messages.length ? 'logAnalysis.send' : 'logAnalysis.analyze')}</button>}
      </div>
    </form>
  </aside>;
};
