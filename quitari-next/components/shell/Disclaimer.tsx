'use client';

import Link from 'next/link';
import { useLang } from '@/lib/i18n/context';

/** Short disclaimer strip on the first screen. It is not a modal and does not block use. */
export function Disclaimer() {
  const { t, dir } = useLang();
  return (
    <aside className="disclaimer" dir={dir}>
      <p className="disclaimer__text">
        {t('shell.disclaimer.text')}{' '}
        <Link href="/about" className="disclaimer__link">
          {t('shell.disclaimer.more')}
        </Link>
      </p>
    </aside>
  );
}
