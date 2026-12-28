import React from 'react';
import { Markdown, MarkdownToJSX } from 'markdown-to-jsx/react';
import './LogAnalysis.css';

const safeLinkDestination = (value: string): string | null => {
  const destination = value.trim();
  if (destination.startsWith('#')) return destination;
  if (!/^(https?:|mailto:)/i.test(destination)) return null;
  try {
    const url = new URL(destination);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? destination : null;
  } catch {
    return null;
  }
};

const AnalysisLink: React.FC<React.AnchorHTMLAttributes<HTMLAnchorElement>> = ({ href, title, children }) => {
  const destination = href ? safeLinkDestination(href) : null;
  return destination ? <a href={destination} title={title} target={destination.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a>
    : <span>{children}</span>;
};

const AnalysisImage: React.FC<{ alt?: string }> = ({ alt }) => <span>{alt || ''}</span>;

const AnalysisTask: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ checked }) =>
  <input type="checkbox" checked={Boolean(checked)} disabled readOnly tabIndex={-1} aria-hidden="true" />;

const AnalysisTable: React.FC<{ children?: React.ReactNode }> = ({ children }) =>
  <div className="overflow-x-auto max-w-full"><table>{children}</table></div>;

const markdownOptions: MarkdownToJSX.Options = {
  disableParsingRawHTML: true,
  disableAutoLink: true,
  forceBlock: true,
  forceWrapper: true,
  sanitizer: value => safeLinkDestination(value),
  overrides: {
    a: AnalysisLink, img: AnalysisImage, table: AnalysisTable, input: AnalysisTask,
    h1: { component: 'h4', props: { className: 'analysis-heading-1' } },
    h2: { component: 'h5', props: { className: 'analysis-heading-2' } },
    h3: { component: 'h6' }, h4: { component: 'h6' }, h5: { component: 'h6' }, h6: { component: 'h6' },
  },
};

export const LogAnalysisMarkdown: React.FC<{ content?: string | null }> = ({ content }) => {
  if (!content) return null;
  return <div className="analysis-text"><Markdown options={markdownOptions}>{content}</Markdown></div>;
};
