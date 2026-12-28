import type { SiteLanguage } from '@/lib/poem-types';

const labels = {
  fr: 'Lire les poèmes en français',
  de: 'Gedichte auf Deutsch lesen',
  es: 'Leer poemas en español',
  it: 'Leggi le poesie in italiano',
};

export default function TranslatedCollectionLink({ language }: { language: SiteLanguage }) {
  if (language === 'ro' || language === 'en-US') return null;
  return <a href={'/?lang=' + language + '&translation=with#collection'}>{labels[language]}</a>;
}
