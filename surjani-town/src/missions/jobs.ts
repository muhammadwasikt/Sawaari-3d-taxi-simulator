import type { Wish } from './places.ts';

export interface Person { name: string; kind: string; look: number }
export interface Stop { who: Person; where: Wish; /** what the goal line says */ goal: string; /** what they say when it arrives */ says: string }
export interface Job {
  id: string; name: string; giver: Person; where: Wish;
  /** what the giver says before one decides */ asks: string[]; yes: string;
  stops: Stop[]; back: { goal: string; says: string };
  /** the thing in the hand: a part of the kit */ carry?: string;
  pay: number; /** for being quick: at most so much more */ tip: number;
  /** metres a second one needs on average, and seconds for the talking */ pace: number; spare: number;
  late: string;
}

export const JOBS: Job[] = [{
  id: 'tea', name: 'While it is hot',
  giver: { name: 'Rafiq', kind: 'man_kurta', look: 7 }, where: { shop: 'shop_kitchen', from: 0, to: 260 },
  asks: ['You there, with the good legs. My boy Danish has his exam today.', 'Three orders are waiting, and tea is only tea while it is hot.', 'Go on foot, or borrow a motorcycle. Nobody here minds. Will you take them round?'],
  yes: 'Hold it straight! The tailor first, he complains the loudest.',
  carry: 'kettle',
  stops: [
    { who: { name: 'Master Yaqoob', kind: 'man_elder', look: 21 }, where: { shop: 'shop_cloth', from: 25, to: 330 }, goal: 'Tea for the tailor', says: 'At last. I have sewn two sleeves on one side, waiting for this.' },
    { who: { name: 'Shabana', kind: 'woman_dupatta', look: 33 }, where: { from: 90, to: 330 }, goal: 'Tea for Shabana', says: 'Still steaming! Tell Rafiq the glasses come back this evening.' },
    { who: { name: 'Uncle Hameed', kind: 'man_kameez', look: 58 }, where: { from: 130, to: 420 }, goal: 'Tea for Uncle Hameed', says: 'My doctor says one cup a day. He never said how big.' },
  ],
  back: { goal: 'Back to Rafiq', says: 'All three, and not a drop on the road? Come again tomorrow.' },
  pay: 300, tip: 150, pace: 2.5, spare: 60, late: 'The tea went cold. Rafiq pours a new pot.',
}];

/** Story jobs that a sector needs for its first star */
export const FOR_A_STAR = 6;
