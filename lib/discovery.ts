import { foldSearch } from './search-normalization';
import type { PoemCard } from './poem-collection';

export type TitleEntry = Pick<PoemCard, 'title' | 'path' | 'id' | 'language'> & { hasAudio: boolean };
export type Discovery = {
  images?: Record<string, string>;
  titleCount: number;
  previous?: TitleEntry;
  next?: TitleEntry;
  nextAudio?: TitleEntry;
  daily?: TitleEntry;
  related: { title: string; path: string; kind: 'video' | 'book' | 'author' }[];
  suggestion?: string;
};

// A transposition in a single word, e.g. iubrie → iubire. Only suggest terms from the collection.
export function suggestWord(query: string, words: string[]) {
  const input = foldSearch(query);
  if (!/^\p{L}{4,32}$/u.test(input)) return;
  for (const word of words) {
    const candidate = foldSearch(word);
    if (candidate.length !== input.length || input === candidate) continue;
    const i = Array.from(input).findIndex((letter, index) => candidate[index] !== letter);
    if (i >= 0 && input.slice(0, i) + input[i + 1] + input[i] + input.slice(i + 2) === candidate) return word;
  }
}
export function resultCount(total: number, first: number, last: number) {
  const label = total === 1 ? 'poem' : total % 100 >= 20 || (total % 100 === 0 && total > 0) ? 'de poeme' : 'poeme';
  return first === 1 && last === total
    ? total === 1
      ? 'Un poem găsit'
      : total + ' ' + label
    : first + '–' + last + ' din ' + total + ' ' + label;
}
export function clockTime(seconds: number) {
  return Number.isFinite(seconds) && seconds > 0
    ? Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
    : '';
}

import { pick } from './site-language';
import type { SiteLanguage } from './poem-types';

// The same permanent playlist address works across languages and title changes.
export const playlists = [
  {
    id: 'iubire',
    stems: ['iubir', 'iubesc', 'iubest', 'dragost', 'sarut', 'love', 'amour', 'liebe', 'amor', 'bacio', 'beso'],
    label: (l: SiteLanguage) => pick(l, 'Iubire', 'Love', 'Amour', 'Liebe', 'Amor', 'Amore'),
  },
  {
    id: 'noapte',
    stems: [
      'noapt',
      'stele',
      'luna',
      'nopti',
      'visur',
      'night',
      'dream',
      'nuit',
      'reve',
      'nacht',
      'traum',
      'noche',
      'sueno',
      'notte',
      'sogn',
    ],
    label: (l: SiteLanguage) =>
      pick(
        l,
        'Nopți și vise',
        'Nights and dreams',
        'Nuits et rêves',
        'Nächte und Träume',
        'Noches y sueños',
        'Notti e sogni',
      ),
  },
  {
    id: 'amintiri',
    stems: [
      'amintir',
      'amintesc',
      'amintest',
      'copilar',
      'trecut',
      'memory',
      'memories',
      'souvenir',
      'erinner',
      'recuerd',
      'ricord',
    ],
    label: (l: SiteLanguage) => pick(l, 'Amintiri', 'Memories', 'Souvenirs', 'Erinnerungen', 'Recuerdos', 'Ricordi'),
  },
];
