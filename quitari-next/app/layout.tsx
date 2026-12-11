import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import '@fontsource/noto-kufi-arabic/400.css';
import '@fontsource/noto-kufi-arabic/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/700.css';
import './globals.css';
import { ToastProvider } from '@/components/shared/Toast';
import { LangProvider } from '@/lib/i18n/context';
import { LANG_COOKIE, parseLang } from '@/lib/i18n/lang';
import { dirFor } from '@/lib/i18n';
import { AppShell } from '@/components/shell/AppShell';

export const metadata: Metadata = {
  title: 'Quitari',
  description: 'Trains in Tunisia: timetables, live positions, and crossing alerts.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b1f3a',
  viewportFit: 'cover',
};

// Runs before first paint. With no qlang cookie yet, a French browser gets 'fr'. Arabic is
// the default, so only the French case needs a reload. The attributes are set server-side
// from the cookie, so there is no wrong-direction flash on later visits.
const FIRST_VISIT_SCRIPT = `(function(){try{if(/(?:^|;\\s*)${LANG_COOKIE}=/.test(document.cookie))return;var fr=(navigator.language||'').toLowerCase().indexOf('fr')===0;document.cookie='${LANG_COOKIE}='+(fr?'fr':'ar')+'; path=/; max-age=31536000; SameSite=Lax';if(fr)location.reload();}catch(e){}})();`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const store = await cookies();
  const lang = parseLang(store.get(LANG_COOKIE)?.value);
  return (
    <html lang={lang} dir={dirFor(lang)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: FIRST_VISIT_SCRIPT }} />
      </head>
      <body>
        <LangProvider lang={lang}>
          <ToastProvider lang={lang}>
            <AppShell>{children}</AppShell>
          </ToastProvider>
        </LangProvider>
      </body>
    </html>
  );
}
