import type { Discovery } from './discovery';
import type { PoemCard } from './poem-collection';
import { poemRecording } from './poem-languages';

// Page boundaries and the next playable poem come from the same ordered filter.
export function collectionNeighbors(poems: PoemCard[], current: string | undefined, explore: Discovery) {
  const position = poems.findIndex(item => item.id === current);
  return {
    position,
    previous: poems[position - 1] ?? explore.previous,
    next: poems[position + 1] ?? explore.next,
    nextAudio: poems.slice(position + 1).find(item => poemRecording(item, item.language).id) ?? explore.nextAudio,
  };
}
