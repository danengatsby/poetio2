'use client';
import { useEffect, useState } from 'react';
import { pick } from '@/lib/site-language';
import type { SiteLanguage } from '@/lib/poem-types';
import { VISIT_IGNORE_KEY } from '@/lib/visits';
import { trackReading } from './visit-tracker';

export function LoadTimeSample({ language: l }: { language: SiteLanguage }) {
  const [bucket, setBucket] = useState('');
  useEffect(() => {
    function measure() {
      try {
        if (localStorage.getItem(VISIT_IGNORE_KEY) === '1' || sessionStorage.getItem('poetio:sample')) return;
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (
          !nav?.loadEventEnd ||
          nav.loadEventEnd <= 0 ||
          ('activationStart' in nav && Number(nav.activationStart) > 0)
        )
          return;
        setBucket(nav.loadEventEnd < 1000 ? 'lt1' : nav.loadEventEnd < 3000 ? '1to3' : 'gte3');
      } catch {
        /* No sample when storage or timing is unavailable. */
      }
    }
    let timer: number;
    function ready() {
      timer = window.setTimeout(measure, 0);
    }
    if (document.readyState === 'complete') ready();
    else window.addEventListener('load', ready, { once: true });
    return () => {
      window.removeEventListener('load', ready);
      window.clearTimeout(timer);
    };
  }, []);
  if (!bucket) return null;
  return (
    <button
      type="button"
      className="secondary-button load-time-sample"
      onClick={() => {
        try {
          sessionStorage.setItem('poetio:sample', '1');
        } catch {
          return;
        }
        trackReading('load_time', bucket, l);
        setBucket('');
      }}
    >
      {pick(
        l,
        'Trimite voluntar timpul de încărcare',
        'Share load time voluntarily',
        'Partager le temps de chargement',
        'Ladezeit freiwillig teilen',
        'Compartir el tiempo de carga',
        'Condividi il tempo di caricamento',
      )}{' '}
      ({bucket === 'lt1' ? '< 1 s' : bucket === '1to3' ? '1–3 s' : '≥ 3 s'})
    </button>
  );
}
