import type { SiteLanguage } from './poem-types';
import { pick } from './site-language';

const themes: Record<string, [string, string, string, string, string, string]> = {
  iubire: ['iubire', 'love', 'amour', 'Liebe', 'amor', 'amore'],
  dor: ['dor', 'longing', 'nostalgie', 'Sehnsucht', 'añoranza', 'nostalgia'],
  visuri: ['visuri', 'dreams', 'rêves', 'Träume', 'sueños', 'sogni'],
  amintiri: ['amintiri', 'memories', 'souvenirs', 'Erinnerungen', 'recuerdos', 'ricordi'],
  iertare: ['iertare', 'forgiveness', 'pardon', 'Vergebung', 'perdón', 'perdono'],
  singurătate: ['singurătate', 'loneliness', 'solitude', 'Einsamkeit', 'soledad', 'solitudine'],
  mister: ['mister', 'mystery', 'mystère', 'Geheimnis', 'misterio', 'mistero'],
  speranță: ['speranță', 'hope', 'espoir', 'Hoffnung', 'esperanza', 'speranza'],
  libertate: ['libertate', 'freedom', 'liberté', 'Freiheit', 'libertad', 'libertà'],
  copilărie: ['copilărie', 'childhood', 'enfance', 'Kindheit', 'infancia', 'infanzia'],
  despărțire: ['despărțire', 'farewell', 'séparation', 'Abschied', 'despedida', 'addio'],
};

export const standardVideoThemes = Object.keys(themes);

export function videoThemeLabel(theme: string, language: SiteLanguage) {
  const known = themes[theme.trim().toLocaleLowerCase('ro')];
  return known ? pick(language, ...known) : theme;
}

export function languageName(code: SiteLanguage, interfaceLanguage: SiteLanguage) {
  return new Intl.DisplayNames([interfaceLanguage], { type: 'language' }).of(code) || code;
}

export function videoLanguageSummary(
  video: { content_language: SiteLanguage; audio_language: SiteLanguage; subtitle_language: SiteLanguage },
  interfaceLanguage: SiteLanguage,
  hasSubtitles: boolean,
) {
  const content = languageName(video.content_language, interfaceLanguage);
  const audio = languageName(video.audio_language, interfaceLanguage);
  const subtitles = hasSubtitles ? languageName(video.subtitle_language, interfaceLanguage) : '';
  return pick(
    interfaceLanguage,
    `Titlu și descriere: ${content} · Audio: ${audio}${subtitles ? ` · Subtitrări: ${subtitles}` : ''}`,
    `Title and description: ${content} · Audio: ${audio}${subtitles ? ` · Subtitles: ${subtitles}` : ''}`,
    `Titre et description : ${content} · Audio : ${audio}${subtitles ? ` · Sous-titres : ${subtitles}` : ''}`,
    `Titel und Beschreibung: ${content} · Audio: ${audio}${subtitles ? ` · Untertitel: ${subtitles}` : ''}`,
    `Título y descripción: ${content} · Audio: ${audio}${subtitles ? ` · Subtítulos: ${subtitles}` : ''}`,
    `Titolo e descrizione: ${content} · Audio: ${audio}${subtitles ? ` · Sottotitoli: ${subtitles}` : ''}`,
  );
}
