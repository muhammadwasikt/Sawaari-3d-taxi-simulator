/** The walkers and passengers; a passenger's number says which of them comes. The first load before play starts. */
export const PEOPLE = ['man_a', 'woman_a', 'man_c', 'woman_c', 'man_b', 'woman_b', 'man_e', 'woman_d', 'man_d'] as const;

/** First names as they are common in each city, for men and for women. */
const NAMES: Record<string, [men: string[], women: string[]]> = {
  metro_central: [['Marcus', 'Liam', 'Mateo', 'Noah', 'Andre', 'Kevin', 'Omar', 'Daniel'], ['Sofia', 'Hannah', 'Chloe', 'Elena', 'Jasmine', 'Maya', 'Grace', 'Nadia']],
  london_thames: [['Oliver', 'George', 'Tariq', 'Harry', 'Kwame', 'Arthur', 'Imran', 'Jack'], ['Amelia', 'Priya', 'Charlotte', 'Zara', 'Emily', 'Abena', 'Isla', 'Megan']],
  tokyo_shibuya: [['Kenji', 'Haruto', 'Daiki', 'Ren', 'Takumi', 'Sota', 'Hiroshi', 'Yuto'], ['Yuki', 'Sakura', 'Aoi', 'Hana', 'Mei', 'Rin', 'Akiko', 'Naomi']],
  cairo_nile: [['Omar', 'Karim', 'Youssef', 'Hassan', 'Mahmoud', 'Tarek', 'Amr', 'Khaled'], ['Amira', 'Nour', 'Mona', 'Salma', 'Yasmin', 'Dina', 'Laila', 'Heba']],
};

export const isWoman = (seed: number): boolean => PEOPLE[seed % PEOPLE.length].startsWith('woman');

/** A name that fits the figure and the city, and nobody else who is offered at the moment. */
export function nameFor(seed: number, cityId: string, taken: ReadonlySet<string> = new Set()): string {
  const list = (NAMES[cityId] ?? NAMES.metro_central)[isWoman(seed) ? 1 : 0];
  // Mixed well: the numbers of rides that follow each other lie in fixed steps
  const from = (Math.imul(seed + 11, 0x9e3779b1) >>> 12) % list.length;
  for (let i = 0; i < list.length; i++) if (!taken.has(list[(from + i) % list.length])) return list[(from + i) % list.length];
  return list[from % list.length];
}
