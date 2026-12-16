export type PoetioArtworkTone = 'blossom' | 'dusk' | 'rain' | 'leaf' | 'paper';

export type PoetioArtwork = {
  src: string;
  tone: PoetioArtworkTone;
};

const artwork: Record<PoetioArtworkTone, PoetioArtwork> = {
  blossom: { src: '/assets/poem-spring.webp', tone: 'blossom' },
  dusk: { src: '/assets/blue-hour.webp', tone: 'dusk' },
  rain: { src: '/assets/poem-rain.webp', tone: 'rain' },
  leaf: { src: '/assets/poem-repair.webp', tone: 'leaf' },
  paper: { src: '/assets/poem-tuesday.webp', tone: 'paper' },
};

function normalized(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function poetioArtworkFor(value: string): PoetioArtwork {
  const subject = normalized(value);
  if (/ploa|rain|lacrim|trist|melancol|singurat/.test(subject)) return artwork.rain;
  if (/amintir|memori|trecut/.test(subject)) return artwork.paper;
  if (/iubir|dragost|sarut|primavar|spring|romant|love/.test(subject)) return artwork.blossom;
  if (/sperant|hope|vindec|repar|natura|verde|leaf/.test(subject)) return artwork.leaf;
  if (/noapt|stea|luna|vis|dor|nostalg|amintir|memori|blue|mister/.test(subject)) return artwork.dusk;
  return artwork.paper;
}

export function poetioToneFor(value: string): PoetioArtworkTone {
  return poetioArtworkFor(value).tone;
}
