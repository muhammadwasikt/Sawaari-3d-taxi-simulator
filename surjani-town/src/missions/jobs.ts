import type { Wish } from './places.ts';

export interface Person { name: string; kind: string; look: number }
interface Base {
  id: string; name: string; giver: Person; where: Wish;
  /** what the giver says before one decides */ asks: string[]; yes: string;
  /** said when it is done, and when it went wrong */ done: string; late: string;
  /** small work that is never used up: each time with other doors */ side?: true; /** other words for the next times, in turn */ again?: { asks: string[]; yes: string; done: string }[]; /** the hour it plays at */ hour?: number;
  pay: number; /** for doing it well: at most so much more */ tip: number; /** what the tip is for, after "up to Rs 150 more" */ well: string;
}
/** Things to bring to doors, against the clock */
export interface Rounds extends Base { kind: 'rounds'; stops: { who: Person; where: Wish; goal: string; says: string }[]; back: string; carry: string; /** the stop from which one has it in the hand */ from?: number; /** m/s and seconds from which the time is made */ pace: number; spare: number }
/** Somebody rides along, and what he holds must not break */
export interface Fare extends Base { kind: 'fare'; vehicle: 'rickshaw'; to: Wish; fetch: string; bring: string; aboard: string; ride: string; wait: string; load?: string; /** below this share one is sent away */ least: number; pieces: number; word: string; hurt: string[]; calm: string }
/** An animal that hides, heard before it is seen, and scared by running feet */
export interface Seek extends Base { kind: 'seek'; hides: Wish[]; listen: string; near: string; lead: string; fled: string; time: number }
/** Something the wind carries off over the lanes */
export interface Chase extends Base { kind: 'chase'; to: Wish; goal: string; low: string }
/** Something to be held steady while another works on it */
export interface Hold extends Base { kind: 'hold'; off: string; hold: string; on: string; offSaid: string; onSaid: string; slip: string[]; half: string }
/** A slow crowd that wants to stay together, and riders who are in a hurry */
export interface Escort extends Base { kind: 'escort'; to: Wish; goal: string; stay: string; guests: Person[]; torn: string[]; held: string }
export type Job = Rounds | Fare | Seek | Chase | Hold | Escort;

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
  aboard: 'Good. I hold the trays, you hold the road.', wait: 'Uncle Nisar is waiting in the rickshaw', least: 0.4,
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
  giver: { name: 'Danish', kind: 'man_shirt', look: 140 }, where: { shop: 'shop_', from: 60, to: 420 }, to: { shop: 'shop_', from: 230, to: 480 },
  asks: ['The exam? Went well, went well. Look up there, quick!', 'Red and green, the best paper in all of Surjani. Its line is nearly through.', 'It comes down here, in the street, clear of the cables. If it ever goes near a wire, let it go: no kite is worth that. Ready?'],
  yes: 'It is cut! Run, run, run!',
  goal: 'After the kite!', low: 'Low enough: jump!',
  done: 'You have it! You really have it! Tomorrow we fly it on the open ground, far from the wires.', late: 'It came down on somebody else. That is the law of kites.',
  pay: 200, tip: 200, well: 'if you catch it early',
}, {
  kind: 'hold', id: 'light', name: 'Hold the ladder', hour: 19.3,
  giver: { name: 'Karim the lineman', kind: 'man_jacket', look: 77 }, where: { from: 0, to: 400 },
  asks: ['The whole block sits in the dark, and Danish says he cannot read by candle.', 'My helper has gone to his cousin. I need somebody who can hold a ladder and does not look at his telephone.', 'You touch nothing up there, and I touch nothing before the switch is off. That is how one gets old in this trade. Coming?'],
  yes: 'First the switch. Off, and I look at it with my own eyes.',
  off: 'Pull the switch down', offSaid: 'Off. Now I climb, and you hold.', hold: 'Keep the ladder straight', on: 'Push the switch up', onSaid: 'Fuse is in, I am down, my hands are off. Now you may.',
  slip: ['Hey! The street is down there, I am up here!', 'Holy patience! Hold it!', 'One more like that and I learn to fly.'], half: 'Half of it done. You have good hands.',
  done: 'Listen: fans, televisions, and somebody cheering. That is my pay.', late: 'Karim comes down with weak knees. We try again when he has had a tea.',
  pay: 400, tip: 200, well: 'for steady hands',
}, {
  kind: 'escort', id: 'wedding', name: 'Keep the wedding together',
  giver: { name: 'Haji Anwar', kind: 'man_elder', look: 300 }, where: { from: 60, to: 420 }, to: { from: 150, to: 260 },
  asks: ['My son marries today! We walk to the bride, with drum and all, as my father did.', 'But everybody on two wheels thinks a wedding is a gap in the traffic.', 'Stand in front of them before they ride through my guests. Politely! Will you?'],
  yes: 'Drummer! Louder! They should hear us in Sector Two!',
  goal: 'Stop the riders', stay: 'Stay with the wedding',
  guests: [{ name: 'the drummer', kind: 'man_kurta', look: 501 }, { name: 'the groom', kind: 'man_kameez', look: 502 }, { name: 'an uncle', kind: 'man_jacket', look: 503 }, { name: 'an aunt', kind: 'woman_dupatta', look: 504 }, { name: 'a cousin', kind: 'man_shirt2', look: 505 }, { name: 'a sister', kind: 'woman_dupatta2', look: 506 }, { name: 'a neighbour', kind: 'woman_shawl', look: 507 }],
  torn: ['He rode through my brother in law!', 'Is this a wedding or a crossing?'], held: 'Thank you, thank you! Have a sweet, brother, and go round.',
  done: 'Nobody lost, nobody late, and the drum still whole. You eat with us!', late: 'Half the guests stand in another street. They start again from the door.',
  pay: 350, tip: 250, well: 'if nobody rides through',
}, {
  kind: 'fare', id: 'ride', name: 'To the doctor and back', side: true, vehicle: 'rickshaw',
  giver: { name: 'Mrs Farzana', kind: 'woman_shawl', look: 611 }, where: { from: 90, to: 480 }, to: { shop: 'shop_store', from: 300, to: 900 },
  asks: ['My knee and I have an appointment. Would you bring a rickshaw?'], yes: 'I wait here, on the step.',
  fetch: 'Find a rickshaw', bring: 'Stop beside Mrs Farzana', aboard: 'Bismillah. Not too fast, my son.', ride: 'Take her to the chemist', wait: 'Mrs Farzana is waiting in the rickshaw', pieces: 100, least: 0.3, word: 'Comfort',
  hurt: ['My knee heard that.', 'Is there a fire somewhere?', 'Slowly, slowly. The chemist does not run away.'], calm: 'This is how one drives. Your mother can be proud.',
  done: 'Here we are, in one piece. Keep the change.', late: 'She gets out and walks the rest. It is safer.',
  again: [
    { asks: ['The knee is better. Now it is the other one. They talk to each other, I think. A rickshaw, please?'], yes: 'The step is mine until you come back.', done: 'You drove better than last time. I was ready to be brave.' },
    { asks: ['My daughter rang. She says I must fetch the drops for my eyes. I say I see very well who can drive. You!'], yes: 'Take the one with a soft seat, if there is one.', done: 'The chemist waves already. He knows my knees by name.' },
    { asks: ['Only the pressure today: they pump up my arm and shake their heads. Will you take me?'], yes: 'Go, go. I count the motorcycles until then.', done: 'Forty one motorcycles. And one good driver.' },
  ],
  pay: 120, tip: 80, well: 'if she sits well',
}, {
  kind: 'rounds', id: 'medicine', name: 'Medicine for a door', side: true,
  giver: { name: 'Saleem the chemist', kind: 'man_shirt', look: 640 }, where: { shop: 'shop_store', from: 90, to: 520 },
  asks: ['A bag of medicine, one door, and somebody who waits for it. Will you run?'], yes: 'The name is on the bag. Go!',
  carry: 'bag', stops: [{ who: { name: 'the neighbour', kind: 'woman_dupatta', look: 641 }, where: { from: 160, to: 520 }, goal: 'Medicine to the door', says: 'So quick! May you never need any yourself.' }],
  back: 'Back to the chemist', done: 'Good. The next bag is never far.', late: 'Saleem has sent his nephew after you.',
  again: [
    { asks: ['Drops for a grandfather who says he needs none. His wife says he does. Will you bring them?'], yes: 'Give them to her, not to him!', done: 'She has rung me already. He took them, and he complained. All is well.' },
    { asks: ['The cough has gone round a whole house. One bag, and please do not stay for tea.'], yes: 'Knock, step back, smile.', done: 'Good. And now wash your hands, here is the soap.' },
    { asks: ['My nephew has a holiday, so the bag has two legs too few. Would you lend it yours?'], yes: 'Left pocket the bag, right pocket the bill. Or the other way.', done: 'Two legs were enough. My nephew needs a whole day for that.' },
  ],
  pay: 100, tip: 60, well: 'if you are quick', pace: 4.3, spare: 24,
}, {
  kind: 'rounds', id: 'puncture', name: 'Flat again', side: true,
  giver: { name: 'Kashif', kind: 'man_jacket', look: 670 }, where: { from: 120, to: 520 },
  asks: ['Flat! Third time this month. If you fetch me a tube from the tyre man, I can be at work before my boss.'], yes: 'The one with the black fingers. He knows my wheel by heart.',
  carry: 'tyre', from: 1, stops: [{ who: { name: 'the tyre man', kind: 'man_kurta', look: 671 }, where: { shop: 'shop_tyres', from: 60, to: 700 }, goal: 'Fetch a tyre', says: 'For Kashif? I should give him a season ticket.' }],
  back: 'Bring Kashif his tyre', done: 'You are a brother. Now where did I put the pump.', late: 'Kashif has pushed it home.',
  again: [
    { asks: ['You will laugh. The front one this time. The back one is as good as new. Could you run to him again?'], yes: 'Tell him I bring sweets one day. He will not believe it.', done: 'One day I buy a bicycle. That has thinner trouble.' },
    { asks: ['A nail, as long as my finger! I have kept it, look. And now I need a tyre again.'], yes: 'He knows the size. He knows my shoe size too.', done: 'Brother, if you ever have a flat, call somebody who can mend it. Not me.' },
    { asks: ['My boss says I should live nearer to the tyre man. He meant it as a joke. Will you go?'], yes: 'Greet his children. I have paid for their school.', done: 'On time two days running. They will think I am ill.' },
  ],
  pay: 110, tip: 60, well: 'if you are quick', pace: 4.2, spare: 26,
}, {
  kind: 'rounds', id: 'shopping', name: 'A list from Rukhsana', side: true,
  giver: { name: 'Rukhsana', kind: 'woman_dupatta2', look: 700 }, where: { from: 60, to: 420 },
  asks: ['Guests in an hour and nothing in the house. Three shops, here is the list. Can you?'], yes: 'And do not let them give you the old onions!',
  carry: 'bag', from: 1, stops: [
    { who: { name: 'the grocer', kind: 'man_kameez', look: 701 }, where: { shop: 'shop_store', from: 50, to: 520 }, goal: 'Lentils from the grocer', says: 'For Rukhsana only the good ones. She comes back otherwise.' },
    { who: { name: 'the cook', kind: 'man_elder', look: 702 }, where: { shop: 'shop_kitchen', from: 50, to: 620 }, goal: 'Biryani from the cook', says: 'Hold it level, the potato is on top!' },
    { who: { name: 'the cloth seller', kind: 'man_shirt2', look: 703 }, where: { shop: 'shop_cloth', from: 50, to: 700 }, goal: 'The cloth she ordered', says: 'Blue, as she said. No, she said blue. I am sure.' },
  ], back: 'Back to Rukhsana', done: 'Everything there! The guests will think I had a week.', late: 'The guests got biscuits.',
  again: [
    { asks: ['The same guests. They liked it, that was my mistake. The same three shops, will you?'], yes: 'And count the change! I do.', done: 'Everything there. This time I told them it took three days.' },
    { asks: ['My sister in law comes to look at the kitchen. She says she comes to look at me. Here is the list.'], yes: 'Run as if she stood behind you.', done: 'Quick, into the cupboard with it. We live like this always, yes?' },
    { asks: ['Nobody comes today. For once I cook for us. But from nothing comes nothing, so: the list!'], yes: 'Take your time. No, do not, I am hungry.', done: 'Sit down, there is a plate for you. No arguing in my kitchen.' },
  ],
  pay: 160, tip: 80, well: 'if you are quick', pace: 4.2, spare: 40,
}];

/** A side job in the words of this time: `turn` is how often it was done before */
export function worded<T extends Job>(job: T, turn: number): T { const n = (job.again?.length ?? 0) + 1, k = turn % n; return k ? { ...job, ...job.again![k - 1] } : job; }

/** Story jobs that a sector needs for its first star */
export const FOR_A_STAR = 6;
/** Side jobs for the second, places for the third */
export const SIDE_STAR = 8;
export const FIND_STAR = 10;
