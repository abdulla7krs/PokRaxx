import type React from 'react';
import {
  ArrowUpTrayIcon, BellIcon, ChartBarIcon, CheckBadgeIcon, ChatBubbleLeftRightIcon, ClockIcon, Cog6ToothIcon, CommandLineIcon, DevicePhoneMobileIcon, DocumentDuplicateIcon,
  DocumentTextIcon, HomeIcon, QuestionMarkCircleIcon, ServerStackIcon, SparklesIcon, UserGroupIcon, WrenchScrewdriverIcon, QueueListIcon,
} from '@heroicons/react/24/outline';
import { L } from './L';

// @group Nav : every page once, in one place. The side menu, the bar at the bottom of a phone, «المزيد» and the search all read this list.
export interface NavItem { path: string; label: string; icon: React.ElementType; hint: string; short?: string; also?: string[] }

// what one opens every day
export const DAILY: NavItem[] = [
  { path: '/', label: L('Home'), icon: HomeIcon, hint: L('Your programs and how the phone is doing'), also: ['/process', '/projects'] },
  { path: '/phone-health', label: L('Phone health'), short: L('Phone'), icon: DevicePhoneMobileIcon, hint: L('Temperature, battery, memory and storage, live') },
  { path: '/monitoring', label: L('Alerts'), icon: BellIcon, hint: L('What went wrong and when, and what is being watched') },
  { path: '/upload-deploy', label: L('Upload a project'), short: L('Upload'), icon: ArrowUpTrayIcon, hint: L('A zip file becomes a running site or bot') },
  { path: '/wa-archive', label: L('WhatsApp archive'), icon: ChatBubbleLeftRightIcon, hint: L('Search your saved chats and download them') },
  { path: '/guests', label: L('People and access'), icon: UserGroupIcon, hint: L('Who may open which project, and until when') },
  { path: '/self-repair', label: L('Self-repair'), icon: WrenchScrewdriverIcon, hint: L('Checks everything, cleans up and restarts what hangs') },
];
// for special cases; folded away until one needs them
export const TOOLS: NavItem[] = [
  { path: '/logs', label: L('Live logs'), icon: QueueListIcon, hint: L('What a program is writing right now') },
  { path: '/metrics', label: L('Measurements'), icon: ChartBarIcon, hint: L('Processor and memory of every program over time') },
  { path: '/cron-jobs', label: L('Scheduled tasks'), icon: ClockIcon, hint: L('A script that runs by itself at a set time') },
  { path: '/deploy', label: L('Start from a folder'), icon: CommandLineIcon, hint: L('Start a program whose files are already on the server') },
  { path: '/cluster', label: L('Several copies'), icon: DocumentDuplicateIcon, hint: L('Run one program several times at once') },
  { path: '/ecosystem', label: L('Setup file'), icon: DocumentTextIcon, hint: L('One file that starts all your programs on another server') },
  { path: '/remote', label: L('Other servers'), icon: ServerStackIcon, hint: L('Follow a second server from here, over SSH') },
];
export const REST: NavItem[] = [
  { path: '/settings', label: L('Settings'), icon: Cog6ToothIcon, hint: L('Look, password, updates') },
  { path: '/whats-new', label: L("What's new"), icon: SparklesIcon, hint: L('What changed in each version') },
  { path: '/help', label: L('Help'), icon: QuestionMarkCircleIcon, hint: L('How things are done here') },
  { path: '/rights', label: L('Rights'), icon: CheckBadgeIcon, hint: L('Whose work this is, and its licence') },
];
export const ALL = [...DAILY, ...TOOLS, ...REST];

export const isHere = (item: NavItem, path: string): boolean =>
  item.path === path || (item.path !== '/' && path.startsWith(`${item.path}/`)) || !!item.also?.some(a => path === a || path.startsWith(`${a}/`));
