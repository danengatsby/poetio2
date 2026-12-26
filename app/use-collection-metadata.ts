import { useEffect } from 'react';
import { excerpt, languagePath, siteOrigin } from '@/lib/content-metadata';
import { withoutLeadingTitle, type PoemCard } from '@/lib/poem-collection';
import type { SiteLanguage } from '@/lib/poem-types';

// In-page navigation uses pushState to keep the current player and browser history.
export function useCollectionMetadata(
  selected: Pick<PoemCard, 'title' | 'path' | 'content' | 'author'> | undefined,
  language: SiteLanguage,
  image?: string,
) {
  useEffect(() => {
    if (!selected) return;
    const oldTitle = document.title;
    const pathname = location.pathname;
    const lang = new URL(location.href).searchParams.get('lang') ?? language;
    const url = siteOrigin + languagePath(selected.path, language);
    const summary = excerpt(withoutLeadingTitle(selected.content, selected.title), selected.title);
    const changes: Array<() => void> = [];
    function set(selector: string, attribute: string, value: string) {
      document.querySelectorAll(selector).forEach(el => {
        const previous = el.getAttribute(attribute);
        el.setAttribute(attribute, value);
        changes.push(() => (previous === null ? el.removeAttribute(attribute) : el.setAttribute(attribute, previous)));
      });
    }
    document.title = selected.title + ' — ' + (selected.author ? selected.author + ' · ' : '') + 'Poetio';
    set('link[rel=canonical]', 'href', url);
    set('meta[property="og:url"]', 'content', url);
    set(
      'meta[property="og:title"],meta[name="twitter:title"],meta[property="og:image:alt"]',
      'content',
      selected.title,
    );
    set('meta[name=description],meta[property="og:description"],meta[name="twitter:description"]', 'content', summary);
    if (image) set('meta[property="og:image"],meta[name="twitter:image"]', 'content', siteOrigin + image);
    return () => {
      // vinext can update head elements in place before unmounting the old route.
      if (location.pathname !== pathname || (new URL(location.href).searchParams.get('lang') ?? language) !== lang)
        return;
      document.title = oldTitle;
      changes.forEach(restore => restore());
    };
  }, [selected, language, image]);
}
