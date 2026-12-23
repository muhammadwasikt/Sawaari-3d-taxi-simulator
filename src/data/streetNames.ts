/** Names that the map data has only in another script, as they are written on local signs in Latin letters. */
const LATIN: Record<string, string> = {
  道玄坂上: 'Dogenzaka-ue',
  '(道玄坂上)': 'Dogenzaka-ue',
  道玄坂小路: 'Dogenzaka-koji',
  希望通り: 'Kibo-dori Street',
  夢二通り: 'Yumeji-dori Street',
  旧大山街道: 'Old Oyama-kaido',
  明治通り: 'Meiji-dori Avenue',
  玉川通り: 'Tamagawa-dori',
  円山坂: 'Maruyama-zaka',
  松涛文化村ストリート: 'Shoto Bunkamura Street',
  SAKURAストリート: 'Sakura Street',
  渋谷さくら坂: 'Shibuya Sakura-zaka',
  八幡橋: 'Hachiman-bashi Bridge',
  金王橋: 'Konno-bashi Bridge',
  間坂: 'Ma-zaka',
  徒歩橋: 'Footbridge',
  'شارع التحرير': 'Tahrir Street',
};

/** Roads that have only a number in the files of the administration. */
const NUMBERED = /第?\d+号/;
const NAMELESS = 'Side street';

/** A street or corner as a driver would read it on a sign. */
export function readableName(name: string): string {
  if (name.startsWith('Near ')) return `Near ${readableName(name.slice(5))}`;
  const parts = name.split(' / ').map((part) => {
    if (NUMBERED.test(part)) return NAMELESS;
    return LATIN[part.trim()] ?? part;
  });
  const real = [...new Set(parts)].filter((p) => p !== NAMELESS);
  return real.length ? real.join(' / ') : NAMELESS;
}
