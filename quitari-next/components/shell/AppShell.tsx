'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useLang } from '@/lib/i18n/context';
import { LangSwitch } from './LangSwitch';

const TABS = [
  { href: '/trip', key: 'shell.nav.trip', icon: 'route' },
  { href: '/map', key: 'shell.nav.map', icon: 'pin' },
  { href: '/alert', key: 'shell.nav.alert', icon: 'bell' },
  { href: '/board', key: 'shell.nav.board', icon: 'list' },
] as const;

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Small line icons. They are decorative: the text label next to each one is the name. */
function TabIcon({ name }: { name: string }) {
  const common = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false };
  switch (name) {
    case 'route':
      return (
        <svg {...common}>
          <circle cx="6" cy="19" r="2" />
          <circle cx="18" cy="5" r="2" />
          <path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7" />
        </svg>
      );
    case 'pin':
      return (
        <svg {...common}>
          <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.5" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" />
          <path d="M10 21h4" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M5 6h14M5 12h14M5 18h9" />
        </svg>
      );
  }
}

/** Header with language switch and More, the four-tab bottom navigation, and the page area. */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLang();
  const pathname = usePathname();
  return (
    <div className="app-shell">
      <header className="app-header">
        <Link href="/trip" className="app-brand">
          {t('app.name')}
        </Link>
        <div className="app-header__actions">
          <LangSwitch />
          <Link href="/more" className="app-more">
            {t('shell.more')}
          </Link>
        </div>
      </header>

      <main className="app-main">{children}</main>

      <nav className="bottom-nav" aria-label={t('shell.nav.label')}>
        <ul className="bottom-nav__list">
          {TABS.map((tab) => {
            const active = isActive(pathname, tab.href);
            return (
              <li key={tab.href}>
                <Link href={tab.href} className={`bottom-nav__link${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
                  <TabIcon name={tab.icon} />
                  <span className="bottom-nav__label">{t(tab.key)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
