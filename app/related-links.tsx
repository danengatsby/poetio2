'use client';
import type { Suggestion } from '@/db/related-reading';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, withSiteLanguage } from '@/lib/site-language';
import { trackReading } from './visit-tracker';
import './related-links.css';

export default function RelatedLinks({
  items,
  language,
  skip,
}: {
  items?: Suggestion[];
  language: SiteLanguage;
  skip?: string;
}) {
  const list = items?.filter(item => item.id !== skip);
  if (!list?.length) return null;
  const heading = pick(
    language,
    'Pe aceeași temă',
    'On the same theme',
    'Sur le même thème',
    'Zum gleichen Thema',
    'Sobre el mismo tema',
    'Sullo stesso tema',
  );
  const labels = {
    poem: pick(language, 'Poem', 'Poem', 'Poème', 'Gedicht', 'Poema', 'Poesia'),
    book: pick(language, 'Carte', 'Book', 'Livre', 'Buch', 'Libro', 'Libro'),
    video: 'Video',
  };
  return (
    <nav className="related-links" aria-label={heading}>
      <strong>{heading}</strong>
      {list.map(item => (
        <a
          key={item.kind}
          href={withSiteLanguage(item.path, language)}
          onClick={() => {
            trackReading('recommendation', item.id, language);
            if (item.kind === 'book') trackReading('book', item.id, language);
            if (item.kind === 'poem') trackReading('select', item.id, language);
          }}
        >
          {labels[item.kind]} · {item.title} ↗
        </a>
      ))}
    </nav>
  );
}
