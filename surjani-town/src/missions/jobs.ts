import type { Wish } from './places.ts';

export interface Person { name: string; kind: string; look: number }
interface Base {
  id: string; name: string; giver: Person; where: Wish;
  /** what the giver says before one decides */ asks: string[]; yes: string;
  /** said when it is done, and when it went wrong */ done: string; late: string;
  pay: number; /** for doing it well: at most so much more */ tip: number; /** what the tip is for, after "up to Rs 150 more" */ well: string;
}
/** Things to bring to doors, against the clock */
export interface Rounds extends Base { kind: 'rounds'; stops: { who: Person; where: Wish; goal: string; says: string }[]; back: string; carry: string; /** m/s and seconds from which the time is made */ pace: number; spare: number }
/** Somebody rides along, and what he holds must not break */
export interface Fare extends Base { kind: 'fare'; vehicle: 'rickshaw'; to: Wish; fetch: string; bring: string; ride: string; load: string; pieces: number; word: string; hurt: string[]; calm: string }
/** An animal that hides, heard before it is seen, and scared by running feet */
export interface Seek extends Base { kind: 'seek'; hides: Wish[]; listen: string; near: string; lead: string; fled: string; time: number }
/** Something the wind carries off over the lanes */
export interface Chase extends Base { kind: 'chase'; to: Wish; goal: string; low: string }
export type Job = Rounds | Fare | Seek | Chase;

export const JOBS: Job[] = [{
  kind: 'rounds', id: 'tea', name: 'While it is hot',
  giver: { name: 'Rafiq', kind: 'man_kurta', look: 7 }, where: { shop: 'shop_kitchen', from: 0, to: 260 },
  asks: ['You there, with the good legs. My boy Danish has his exam today.', 'Three orders are waiting, and tea is only tea while it is hot.', 'Run, or borrow a motorcycle. Nobody here minds. Will you take them round?'],
  yes: 'Hold it straight! Shabana first, she has guests.',
  carry: 'kettle',
  stops: [
    { who: { name: 'Shabana', kind: 'woman_dupatta', look: 33 }, where: { from: 90, to: 330 }, goal: 'Tea for Shabana', says: 'Still steaming! Tell Rafiq the glasses come back this evening.' },
    { who: { name: 'Master Yaqoob', kind: 'man_elder', look: 21 }, where: { shop: 'shop_cloth', from: 60, to: 400 }, goal: 'Tea for the tailor', says: 'At last. I have sewn two sleeves on one side, waiting for this.' },
    { who: { name: 'Uncle Hameed', kind: 'man_kameez', look: 58 }, where: { from: 130, to: 420 }, goal: 'Tea for Uncle Hameed', says: 'My doctor says one cup a day. He never said how big.' },
  ],
  back: 'Back to Rafiq', done: 'All three, and not a drop on the road? Come again tomorrow.', late: 'The tea went cold. Rafiq pours a new pot.',
  pay: 300, tip: 150, well: 'if you are quick', pace: 4.3, spare: 36,
}, {
  kind: 'fare', id: 'eggs', name: 'Thirty dozen', vehicle: 'rickshaw',
  giver: { name: 'Uncle Nisar', kind: 'man_kameez', look: 412 }, where: { shop: 'shop_store', from: 40, to: 420 }, to: { shop: 'shop_kitchen', from: 480, to: 1100 },
  asks: ['Thirty dozen eggs, my friend, and a baker who wants every one of them.', 'The last driver took the corner as if a dog were after him. We had omelette for a week.', 'Bring a rickshaw and drive as if your grandmother sat in the back. Well?'],
  yes: 'Any rickshaw that stands about will do. I wait here.',
  fetch: 'Find a rickshaw', bring: 'Stop beside Uncle Nisar', ride: 'Take the eggs to the baker', load: 'eggs', pieces: 360, word: 'Eggs',
  hurt: ['Slowly! Did you hear that? That was breakfast.', 'My friend, brake with the toe, not with the heel.', 'That corner had eggs in it. Had.', 'I am holding them with my knees already!'],
  calm: 'Smooth as butter. My grandmother would sleep.',
  done: 'I will count them twice. No, I trust you. Once.', late: 'Nisar looks into the trays and says nothing for a long time.',
  pay: 350, tip: 250, well: 'for whole eggs',
}, {
  kind: 'seek', id: 'goat', name: 'A bell in the lanes',
  giver: { name: 'Khala Bano', kind: 'woman_dupatta2', look: 91 }, where: { from: 60, to: 330 }, hides: [{ from: 110, to: 300 }, { from: 110, to: 340 }, { from: 90, to: 360 }],
  asks: ['Have you seen a brown goat? She answers to Rani. That is, she does not answer.', 'She wears a small bell. Stand still and listen, then you know the way.', 'But never run at her. Rani is quicker than you, and she knows it. Will you look?'],
  yes: 'Go gently! She likes people who are in no hurry.',
  listen: 'Listen for the bell', near: 'Walk up slowly', lead: 'Lead Rani home', fled: 'Off she goes! Too fast, that was.', time: 420,
  done: 'There you are, you queen of trouble! Come in, both of you.', late: 'Rani came home by herself and is eating the laundry.',
  pay: 300, tip: 200, well: 'if you find her soon',
}, {
  kind: 'chase', id: 'kite', name: 'Cut loose',
  giver: { name: 'Danish', kind: 'man_shirt', look: 140 }, where: { from: 30, to: 300 }, to: { from: 300, to: 520 },
  asks: ['The exam? Went well, went well. Look up there, quick!', 'Red and green, the best paper in all of Surjani. Its line is nearly through.', 'When it goes, whoever catches the line keeps the kite. You run, I shout. Ready?'],
  yes: 'It is cut! Run, run, run!',
  goal: 'After the kite!', low: 'Low enough: jump!',
  done: 'You have it! You really have it! Come up and fly it with us.', late: 'It came down on somebody else. That is the law of kites.',
  pay: 200, tip: 200, well: 'if you catch it early',
}];

/** Story jobs that a sector needs for its first star */
export const FOR_A_STAR = 6;
