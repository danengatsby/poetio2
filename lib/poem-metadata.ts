import type { Poem, SiteLanguage } from './poem-types';
import { contentMetadata, excerpt } from './content-metadata';
import { poemImage } from './poem-images';
import { poemVersion } from './poem-languages';
import { poemPath } from './poem-path';
import { withoutLeadingTitle } from './poem-collection';
import { SITE_LANGUAGES } from './site-language';

/**
 * Title, summary, picture and canonical address of a poem, for its own page and for the
 * collection opened on it (/?poem=…), so a shared link previews the poem itself.
 */
export function poemMetadata(poem: Poem, language: SiteLanguage) {
  const translation = poemVersion(poem, language);
  const version = translation ?? poem;
  return contentMetadata({
    title: version.title,
    author: poem.author,
    description: excerpt(withoutLeadingTitle(version.content, version.title), version.title),
    path: poemPath(poem),
    image: poemImage(poem) + (poem.image_id ? '?w=1280' : ''),
    language: translation ? language : poem.source_language,
    updated: poem.updated_at,
    published: poem.created_at,
    // hreflang lists only the languages that have their own version of this poem.
    languages: SITE_LANGUAGES.filter(other => poemVersion(poem, other)),
  });
}
