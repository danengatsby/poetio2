import { biographySource } from './dan-enache';
import { languagePath, siteOrigin } from './content-metadata';
import type { SiteLanguage } from './poem-types';

export const authorId = siteOrigin + '/autor#person';

export function authorProfile(language: SiteLanguage) {
  return {
    '@type': 'Person',
    '@id': authorId,
    name: 'Dan Enache',
    url: siteOrigin + languagePath('/autor', language),
    image: siteOrigin + '/assets/dan-enache.jpg',
    jobTitle: 'Poet',
    sameAs: [biographySource],
  };
}
