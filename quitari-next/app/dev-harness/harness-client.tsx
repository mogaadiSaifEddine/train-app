'use client';

import { useState } from 'react';
import { Attribution } from '@/components/shared/Attribution';
import { LiveBadge } from '@/components/shared/LiveBadge';
import { StationPicker } from '@/components/shared/StationPicker';
import { ToastProvider, useToast } from '@/components/shared/Toast';
import { translate, type Lang } from '@/lib/i18n';

function ToastButtons({ lang }: { lang: Lang }) {
  const toast = useToast();
  return (
    <div>
      <button type="button" onClick={() => toast.show(translate(lang, 'harness.msgInfo'))}>
        {translate(lang, 'harness.kindInfo')}
      </button>
      <button type="button" onClick={() => toast.show(translate(lang, 'harness.msgError'), 'error')}>
        {translate(lang, 'harness.kindError')}
      </button>
    </div>
  );
}

export function HarnessClient() {
  const [ar, setAr] = useState<string | null>(null);
  const [fr, setFr] = useState<string | null>(null);
  return (
    <ToastProvider>
      <main style={{ padding: 12, display: 'grid', gap: 16 }}>
        <StationPicker label="Arabic (RTL)" value={ar} onChange={setAr} lang="ar" />
        <StationPicker label="French" value={fr} onChange={setFr} lang="fr" />
        <div>
          <LiveBadge state="live" />
          <LiveBadge state="timetable" />
        </div>
        <ToastButtons lang="ar" />
        <Attribution sources={['osm', 'esri', 'openmeteo', 'mawaqit']} />
      </main>
    </ToastProvider>
  );
}
