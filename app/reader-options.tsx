'use client';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick } from '@/lib/site-language';
import { poemReadingKey, type PoemReadingPreferences } from '@/lib/poem-reading';
import usePoemReadingPreferences from './use-poem-reading-preferences';
import { useState } from 'react';
export function ReaderOptions({ language: l }: { language: SiteLanguage }) {
  const value = usePoemReadingPreferences();
  const [failed, setFailed] = useState(false);
  function save(change: Partial<PoemReadingPreferences>) {
    try {
      localStorage.setItem(poemReadingKey, JSON.stringify({ ...value, ...change }));
      window.dispatchEvent(new StorageEvent('storage', { key: poemReadingKey }));
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <label>
        {pick(l, 'Mărime text', 'Text size', 'Taille du texte', 'Textgröße', 'Tamaño de letra', 'Dimensione testo')} ·{' '}
        {value.textSize * 16} px
        <input
          type="range"
          min="1"
          max="2"
          step="0.125"
          value={value.textSize}
          onChange={e => save({ textSize: Number(e.target.value) })}
        />
      </label>
      <label>
        {pick(
          l,
          'Lățimea textului',
          'Text width',
          'Largeur du texte',
          'Textbreite',
          'Ancho del texto',
          'Larghezza del testo',
        )}
        <select value={value.width} onChange={e => save({ width: e.target.value as PoemReadingPreferences['width'] })}>
          <option value="narrow">{pick(l, 'Îngust', 'Narrow', 'Étroit', 'Schmal', 'Estrecho', 'Stretto')}</option>
          <option value="normal">Standard</option>
          <option value="wide">{pick(l, 'Lat', 'Wide', 'Large', 'Breit', 'Ancho', 'Largo')}</option>
        </select>
      </label>
      <label>
        {pick(l, 'Spațiere între rânduri', 'Line spacing', 'Interligne', 'Zeilenabstand', 'Interlineado', 'Interlinea')}
        <select value={value.spacing || 1.75} onChange={event => save({ spacing: Number(event.target.value) })}>
          {[1.5, 1.75, 2].map(n => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {failed && (
        <span role="alert">
          {pick(
            l,
            'Stocare blocată',
            'Storage blocked',
            'Stockage bloqué',
            'Speicher blockiert',
            'Almacenamiento bloqueado',
            'Archiviazione bloccata',
          )}
        </span>
      )}
    </>
  );
}
