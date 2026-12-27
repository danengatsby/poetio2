import { useEffect } from 'react';
import { ogLocale } from '@/lib/site-language';
import { excerpt, languageAlternates, languagePath, siteOrigin } from '@/lib/content-metadata';
import { withoutLeadingTitle, type PoemCard } from '@/lib/poem-collection';
import type { SiteLanguage } from '@/lib/poem-types';

// In-page navigation uses pushState to keep the current player and browser history.
export function useCollectionMetadata(
  selected: Pick<PoemCard, 'title' | 'path' | 'content' | 'author' | 'language' | 'languages'> | undefined,
  language: SiteLanguage,
  image?: string,
) {
  useEffect(() => {
    if (!selected) return;
    const oldTitle = document.title;
    const pathname = location.pathname;
    const lang = new URL(location.href).searchParams.get('lang') ?? language;
    const url = siteOrigin + languagePath(selected.path, selected.language);
    const summary = excerpt(withoutLeadingTitle(selected.content, selected.title), selected.title);
    const changes: Array<() => void> = [];
    const temporary: Element[] = [];
    function set(selector: string, attribute: string, value: string | null) {
      document.querySelectorAll(selector).forEach(el => {
        const previous = el.getAttribute(attribute);
        if (previous === value) return;
        if (value === null) el.removeAttribute(attribute);
        else el.setAttribute(attribute, value);
        changes.push(() => {
          if (el.getAttribute(attribute) !== value) return;
          if (previous === null) el.removeAttribute(attribute);
          else el.setAttribute(attribute, previous);
        });
      });
    }
    function link(rel: string, href: string, hreflang?: string) {
      const selector = 'link[rel="' + rel + '"]' + (hreflang ? '[hreflang="' + hreflang + '"]' : '');
      if (document.querySelector(selector)) return set(selector, 'href', href);
      const el = document.createElement('link');
      el.rel = rel;
      el.href = href;
      if (hreflang) el.hreflang = hreflang;
      document.head.append(el);
      temporary.push(el);
    }
    document.title = selected.title + ' — ' + (selected.author ? selected.author + ' · ' : '') + 'Poetio';
    link('canonical', url);
    const alternates = languageAlternates(selected.path, selected.languages);
    // Keep React's head nodes in place so Back can restore the original collection.
    document.querySelectorAll<HTMLLinkElement>('link[rel=alternate][hreflang]').forEach(el => {
      if (!alternates[el.hreflang]) {
        const selector = 'link[rel=alternate][hreflang="' + el.hreflang + '"]';
        set(selector, 'href', null);
        set(selector, 'hreflang', null);
      }
    });
    for (const [lang, href] of Object.entries(alternates)) link('alternate', href, lang);
    set('meta[property="og:locale"]', 'content', ogLocale(selected.language));
    set('meta[property="og:url"]', 'content', url);
    set(
      'meta[property="og:title"],meta[name="twitter:title"],meta[property="og:image:alt"]',
      'content',
      selected.title,
    );
    set('meta[name=description],meta[property="og:description"],meta[name="twitter:description"]', 'content', summary);
    if (image) set('meta[property="og:image"],meta[name="twitter:image"]', 'content', siteOrigin + image);
    return () => {
      temporary.forEach(el => el.remove());
      // vinext can update head elements in place before unmounting the old route.
      if (location.pathname !== pathname || (new URL(location.href).searchParams.get('lang') ?? language) !== lang)
        return;
      document.title = oldTitle;
      changes.forEach(restore => restore());
    };
  }, [selected, language, image]);
}
