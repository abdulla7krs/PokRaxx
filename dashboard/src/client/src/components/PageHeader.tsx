import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftIcon, ArrowRightIcon } from '@heroicons/react/24/outline';
import { L, RTL } from '../L';

// @group PageHeader : the top of every page: its name, one line about what it is for, and what one can do here
interface PageHeaderProps { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: { to: string; label: string } }
const Back = RTL ? ArrowRightIcon : ArrowLeftIcon;
const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, actions, back }) => (
  <header className="mb-5 sm:mb-6">
    {back && <Link to={back.to} aria-label={L('Back to {0}', back.label)} className="keep inline-flex items-center gap-1.5 -ms-1 py-1 px-1 mb-1 rounded text-sm text-subtle hover:text-ink no-underline"><Back className="h-4 w-4" aria-hidden="true" />{back.label}</Link>}
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-[46rem]">
        <h1 className="text-2xl leading-snug m-0 break-words">{title}</h1>
        {subtitle && <p className="m-0 mt-1 text-sm text-subtle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </div>
  </header>
);
export default PageHeader;
