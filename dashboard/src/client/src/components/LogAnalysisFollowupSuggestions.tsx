import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLogAnalysis } from './LogAnalysisContext';
import { AnalysisMessage } from './logAnalysisTypes';
import { createLogAnalysisFollowupQuestion, getLogAnalysisFollowups } from './logAnalysisFollowups';

export const LogAnalysisFollowupSuggestions: React.FC<{ message: AnalysisMessage }> = ({ message }) => {
  const { t } = useTranslation();
  const state = useLogAnalysis();
  if (message.status !== 'completed' || !message.result?.analysis.trim()) return null;
  const disabled = state.busy || state.running;
  const handleSuggestion = (event: React.MouseEvent<HTMLButtonElement>, suggestion: string) => {
    if (disabled) return;
    state.setQuestion(createLogAnalysisFollowupQuestion(suggestion, message.question,
      (question, followup) => t('logAnalysis.suggestions.reference', { question, suggestion: followup })));
    event.currentTarget.closest('aside')?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  };
  return <section aria-label={t('logAnalysis.suggestions.title')} className="mt-3 border-t border-line pt-3">
    <p className="mb-2 text-xs text-subtle">{t('logAnalysis.suggestions.title')}</p>
    <div className="space-y-2">
      {getLogAnalysisFollowups(message.result.analysis).map(key => {
        const suggestion = t(`logAnalysis.suggestions.${key}`);
        return <button type="button" key={key} disabled={disabled} className="btn w-full !justify-start text-start"
          onClick={event => handleSuggestion(event, suggestion)}>{suggestion}</button>;
      })}
    </div>
  </section>;
};
