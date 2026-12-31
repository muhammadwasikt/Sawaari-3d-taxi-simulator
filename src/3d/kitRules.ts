/** How the modelled parts of one city are put together. */
export interface KitRules {
  file: string;
  /** Awnings, doors, boxes. */
  cloth: string[];
  /** Fire escape or outside stairs on lower houses. */
  stairs: boolean;
  /** One punched window in so many has a cooler. */
  coolerEvery: number;
  /** `win2b` instead of `win2`: one window in so many, or for the whole of one building in so many. */
  balcony: { every: number; wholeHouse: boolean };
  /** How far the crown of a house hangs down over its wall, and how many houses in five have it. */
  crown: { drop: number; ofFive: number };
  roof: { tank: string | null; tankOfFive: number; hut: string; small: string[] };
  /** Shares of a pavement; null leaves a gap. */
  pavement: (string | null)[];
  /** Metres of pavement a part needs in front of the wall, and what stands there when there is less. */
  room: Record<string, [metres: number, instead: string]>;
  /** Metres of the 4 m of a shop between which the kit's goods on the pavement are left out: people walk close to the walls there. The poles of the awning stand outside of it. */
  doorway?: [from: number, to: number];
}

export const KIT_RULES: Record<string, KitRules> = {
  metro_central: {
    file: 'new_york',
    cloth: ['#1f4d3a', '#7c1f22', '#1d2f52', '#23272a', '#8a5a1f', '#4a2f5a', '#2f5d66', '#8c2f1c'],
    stairs: true,
    coolerEvery: 11,
    balcony: { every: 4, wholeHouse: false },
    crown: { drop: 0.32, ofFive: 4 },
    roof: { tank: 'tank', tankOfFive: 3, hut: 'hut', small: ['plant'] },
    pavement: ['hydrant', null, 'bin', 'news', 'boxes', 'mailbox', 'sign', null, 'rack', 'planter', 'bench', 'bin', 'bench', null, 'utility', 'sign', null, 'cart', null],
    room: { shop1: [2, 'shop2'], shop3: [2, 'shop0'], entry: [1.9, 'gwin'] },
  },
  london_thames: {
    file: 'london',
    cloth: ['#17324a', '#1d3b2a', '#6d1a22', '#1a1c1f', '#2a2f52', '#4d5a3a', '#7a2b1c', '#33424a'],
    stairs: false,
    coolerEvery: 0,
    balcony: { every: 3, wholeHouse: true },
    crown: { drop: 0.28, ofFive: 4 },
    roof: { tank: null, tankOfFive: 0, hut: 'chimney', small: ['chimney', 'plant', 'chimney'] },
    pavement: ['bollard', null, 'bin', 'boxes', 'sign', 'bollard', null, 'mailbox', 'bench', 'rack', 'planter', null, 'bench', 'bollard', null, 'beacon', null, 'utility', null],
    room: { shop1: [2, 'shop2'], shop3: [2, 'shop0'], entry: [1.9, 'garage'], gwin: [1.8, 'garage'] },
  },
  tokyo_shibuya: {
    file: 'tokyo',
    cloth: ['#1c3557', '#a4262c', '#1f5a48', '#e6e2d6', '#33363a', '#c0752a', '#5a2f4a', '#e3e6e8'],
    stairs: true,
    coolerEvery: 2,
    balcony: { every: 3, wholeHouse: true },
    crown: { drop: 0, ofFive: 5 },
    roof: { tank: 'tank', tankOfFive: 3, hut: 'hut', small: ['plant', 'billboard', 'plant'] },
    pavement: ['vending', null, 'planter', 'rack', 'boxes', 'board', 'cone', null, 'barrier', 'planter', null, 'vending', 'mailbox', null, 'utility', 'rack', null, 'sign', null],
    room: { shop0: [1.3, 'shop2'], shop3: [1.3, 'shop2'], entry: [1.5, 'gwin'] },
  },
  cairo_nile: {
    file: 'cairo',
    cloth: ['#a63a2a', '#2f6b4f', '#c98b2e', '#28507a', '#7a2f4a', '#d8c9a4', '#4a6b7a', '#8c5a2a'],
    stairs: false,
    coolerEvery: 3,
    balcony: { every: 3, wholeHouse: true },
    crown: { drop: 0.1, ofFive: 4 },
    roof: { tank: 'tank', tankOfFive: 4, hut: 'hut', small: ['dish', 'tank', 'dish'] },
    pavement: ['cafe', null, 'crates', 'planter', null, 'bin', null, 'cafe', 'sign', null, 'crates', 'boxes', 'bench', 'kiosk', null, 'utility', null],
    room: { shop0: [2.6, 'shop1'], shop1: [1.8, 'shop3'], shop2: [2.6, 'shop3'] },
    doorway: [0.17, 3.83],
  },
};
