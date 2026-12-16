import type { SiteLanguage } from '@/lib/poem-types';
import { pick, withSiteLanguage } from '@/lib/site-language';
import Image from 'next/image';
import Link from 'next/link';
import { biographySource, danEnacheBiography } from '@/lib/dan-enache';
import './about-poetio.css';

const copy = {
  ro: {
    about: 'Despre Poetio',
    biography: 'Schiță biografică',
    portrait: 'Portretul lui Dan Enache',
    read: 'Descoperă poemele',
    source: 'Biografia autorului pe PoetrySoup',
  },
  'en-US': {
    about: 'About Poetio',
    biography: 'Biographical Sketch',
    portrait: 'Portrait of Dan Enache',
    read: 'Explore the poems',
    source: 'Author biography on PoetrySoup',
  },
  fr: {
    about: 'À propos de Poetio',
    biography: 'Esquisse biographique',
    portrait: 'Portrait de Dan Enache',
    read: 'Découvrir les poèmes',
    source: 'Biographie de l’auteur sur PoetrySoup',
  },
  de: {
    about: 'Über Poetio',
    biography: 'Biografische Skizze',
    portrait: 'Porträt von Dan Enache',
    read: 'Die Gedichte entdecken',
    source: 'Biografie des Autors auf PoetrySoup',
  },
  es: {
    about: 'Sobre Poetio',
    biography: 'Esbozo biográfico',
    portrait: 'Retrato de Dan Enache',
    read: 'Descubrir los poemas',
    source: 'Biografía del autor en PoetrySoup',
  },
  it: {
    about: 'Su Poetio',
    biography: 'Profilo biografico',
    portrait: 'Ritratto di Dan Enache',
    read: 'Scopri le poesie',
    source: 'Biografia dell’autore su PoetrySoup',
  },
};

type AboutPoetioProps = {
  language: SiteLanguage;
  portrait?: { src: string; width: number; height: number };
};

export default function AboutPoetio({ language, portrait }: AboutPoetioProps) {
  const text = copy[language];
  const biography = danEnacheBiography[language];
  const sections = biography.sections.map(section => (
    <section key={section.id} className="biography-section" aria-labelledby={`biography-${section.id}`}>
      <h3 id={`biography-${section.id}`}>{section.title}</h3>
      {section.paragraphs.map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </section>
  ));

  return (
    <section
      id="about"
      className={`about-poetio shell${portrait ? '' : ' about-poetio-text'}`}
      aria-labelledby="about-title"
      lang={language}
    >
      {portrait && (
        <div className="about-portrait">
          <Image
            src={portrait.src}
            alt={text.portrait}
            width={portrait.width}
            height={portrait.height}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            unoptimized
          />
        </div>
      )}
      <article className="about-story">
        <div className="about-content">
          <h2 id="about-title">{text.biography}</h2>
          <div className="about-biography">
            <dl className="about-profile">
              {biography.profile.map(fact => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
            {sections[0]}
            <details>
              <summary>
                {pick(
                  language,
                  'Continuă biografia',
                  'Continue reading',
                  'Lire la suite',
                  'Weiterlesen',
                  'Seguir leyendo',
                  'Continua a leggere',
                )}
              </summary>
              {sections.slice(1)}
            </details>
          </div>
          <a className="about-source" href={biographySource} target="_blank" rel="noopener noreferrer">
            {text.source} <span aria-hidden="true">↗</span>
          </a>
        </div>
        <Link className="read-link" href={withSiteLanguage('/#collection', language)} prefetch={false}>
          {text.read}{' '}
          <span className="circle-arrow" aria-hidden="true">
            ↗
          </span>
        </Link>
      </article>
    </section>
  );
}
