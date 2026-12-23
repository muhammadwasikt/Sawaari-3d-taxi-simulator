export const AUTHOR = 'Muhammad Wasi Imran Khatri';

export interface Page {
  file: string;
  /** In menus and breadcrumbs. */
  name: string;
  title: string;
  description: string;
  h1: string;
  /** One line on cards that lead here. */
  teaser: string;
  kind: 'article' | 'page';
  section?: 'guide' | 'about';
  parent?: string;
  city?: string;
  image?: string;
  related?: string[];
  published: string;
  updated: string;
  noindex?: boolean;
}

const first = '2026-12-23';
const guide = { kind: 'article', section: 'guide', parent: 'guide.html', published: first, updated: first } as const;
const city = { kind: 'article', section: 'guide', parent: 'cities.html', published: first, updated: first } as const;
const about = { kind: 'page', section: 'about', published: first, updated: first } as const;

export const PAGES: Page[] = [
  { file: 'guide.html', name: 'Guide', title: 'Sawari Guide: Cities, Taxis, Fares and Rules', h1: 'The Sawari guide', description: 'All guides to the taxi game Sawari in one place: four cities street by street, nine vehicles compared, fares, traffic rules, controls and playing offline.', teaser: 'All guides in one place.', kind: 'page', section: 'about', published: first, updated: first },
  { ...guide, file: 'how-to-play.html', name: 'How to play', title: 'How to Play Sawari: Your First Ride Step by Step', h1: 'How to play: your first ride', description: 'From the first offer to the first fare: how a ride in Sawari works, what the screen shows, what to do when you are stuck, and what to buy first.', teaser: 'The first ride step by step, and what to do with the first money.', image: '/assets/ui/screens/drive.webp', related: ['controls.html', 'earn-more.html', 'traffic-rules.html'] },
  { ...guide, file: 'cities.html', name: 'Cities', title: 'The Four Cities of Sawari Compared', h1: 'Four cities, four ways to drive', description: 'New York, London, Tokyo and Cairo in Sawari compared by the map data behind them: driving side, limits, one-way streets, signals, trip lengths.', teaser: 'Which city suits you: sides, limits, one-way streets and trip lengths.', image: '/assets/ui/screens/cities.webp', related: ['city-new-york.html', 'city-london.html', 'city-tokyo.html', 'city-cairo.html'] },
  { ...city, file: 'city-new-york.html', name: 'New York', city: 'metro_central', title: 'New York Taxi Guide: Metro Central in Sawari', h1: 'New York: driving Metro Central', description: 'A driver’s guide to Metro Central, the Midtown Manhattan district of Sawari: which avenues run which way, Broadway, limits, signals and the longest trips.', teaser: 'One-way avenues, a grid that forgives, and Broadway, which does not fit in.', image: '/assets/site/new-york.webp', related: ['cities.html', 'traffic-rules.html', 'city-london.html'] },
  { ...city, file: 'city-london.html', name: 'London', city: 'london_thames', title: 'London Taxi Guide: Trafalgar Square and Whitehall in Sawari', h1: 'London: round Trafalgar Square', description: 'A driver’s guide to London Thames in Sawari: driving on the left at 20 mph, Trafalgar Square, Whitehall, Haymarket, dead ends by the river, and long trips.', teaser: 'On the left at 20 mph, with a square in the middle that everything passes.', image: '/assets/site/london.webp', related: ['cities.html', 'controls.html', 'city-tokyo.html'] },
  { ...city, file: 'city-tokyo.html', name: 'Tokyo', city: 'tokyo_shibuya', title: 'Tokyo Taxi Guide: Shibuya in Sawari', h1: 'Tokyo: the hills and lanes of Shibuya', description: 'A driver’s guide to Tokyo Shibuya in Sawari: wide main roads and very narrow lanes, five-way junctions, limits from 20 to 60 km/h, and the longest fares.', teaser: 'The largest street network, the narrowest lanes and the longest fares.', image: '/assets/site/tokyo.webp', related: ['cities.html', 'vehicles.html', 'city-cairo.html'] },
  { ...city, file: 'city-cairo.html', name: 'Cairo', city: 'cairo_nile', title: 'Cairo Taxi Guide: Tahrir Square in Sawari', h1: 'Cairo: Tahrir Square and the streets behind it', description: 'A driver’s guide to Cairo Nile Quarter in Sawari: the one-way ring at Tahrir Square, Talaat Harb and Kasr El Nil, limits, detours and rickshaws.', teaser: 'One-way streets round Tahrir Square, where the way is longer than it looks.', image: '/assets/site/cairo.webp', related: ['cities.html', 'earn-more.html', 'city-new-york.html'] },
  { ...guide, file: 'vehicles.html', name: 'Vehicles', title: 'All Nine Sawari Taxis Compared', h1: 'All nine vehicles compared', description: 'Price, fare factor, speed, weight, grip and upgrade costs of all nine vehicles in Sawari, with advice on which to buy first and when an upgrade pays.', teaser: 'Prices, fares, weight and grip, and which one to buy first.', image: '/assets/ui/screens/garage.webp', related: ['earn-more.html', 'city-tokyo.html', 'how-to-play.html'] },
  { ...guide, file: 'earn-more.html', name: 'Earning more', title: 'How Fares Work in Sawari and How to Earn More', h1: 'How fares work, and how to earn more', description: 'The fare formula of Sawari explained with worked examples: distance, tips, the clean drive bonus, what a knock costs, fuel, repairs, levels and missions.', teaser: 'The fare formula with worked examples, tips, bonuses and costs.', image: '/assets/site/paying.webp', related: ['vehicles.html', 'traffic-rules.html', 'cities.html'] },
  { ...guide, file: 'traffic-rules.html', name: 'Traffic rules', title: 'Traffic Rules, Fines and Police in Sawari', h1: 'Traffic rules, fines and the police', description: 'What counts as an offence in Sawari, how long the game waits before a warning or a fine, when the police come, and what happens after an accident.', teaser: 'What is watched, what it costs, and when the police come.', image: '/assets/site/police.webp', related: ['earn-more.html', 'city-london.html', 'controls.html'] },
  { ...guide, file: 'controls.html', name: 'Controls', title: 'Sawari Controls: Keyboard, Touch, Wheel and Tilt', h1: 'Controls for computer, phone and tablet', description: 'All ways to steer in Sawari: keys, gamepad in menus, arrows, a touch wheel and tilting the phone, with advice on sensitivity, views and the driver’s seat.', teaser: 'Keys, arrows, a wheel under your thumb, or the whole phone as the wheel.', image: '/assets/site/wheel.webp', related: ['how-to-play.html', 'phones-and-offline.html', 'city-tokyo.html'] },
  { ...guide, file: 'phones-and-offline.html', name: 'Slow phones and offline', title: 'Sawari on Slow Phones and Without Internet', h1: 'Slow phones, installing and playing offline', description: 'How to get smooth driving on an older phone, how to install Sawari from the browser, which cities work offline, what is stored, and how to fix common trouble.', teaser: 'Smooth driving on an older phone, installing, and playing without a connection.', image: '/assets/ui/screens/cities.webp', related: ['controls.html', 'faq.html', 'privacy.html'] },
  { ...about, file: 'about.html', name: 'About', title: 'About Sawari and Who Makes It', h1: 'About Sawari', description: 'What Sawari is, who makes it, what is real in its four cities and what is invented, how it is paid for, and how to reach the maker.', teaser: 'What the game is, who makes it, and what is real in it.', related: ['making-of.html', 'changelog.html', 'contact.html'] },
  { ...guide, section: 'about', parent: 'about.html', file: 'making-of.html', name: 'How it was made', title: 'How Sawari Was Made: Maps, Cars and People', h1: 'How the game was made', description: 'How four real street maps became a taxi game in the browser: open map data, houses drawn from their outlines, cars designed in code, people, traffic and testing.', teaser: 'From open map data to streets you can drive through in a browser.', image: '/assets/site/tokyo-night.webp', related: ['about.html', 'changelog.html', 'cities.html'] },
  { ...about, file: 'changelog.html', name: 'Changelog', title: 'Sawari Changelog: What Is New', h1: 'What has changed', description: 'What changed in Sawari in December 2026: real street maps, nine new vehicles, traffic rules, the driver’s seat, new menus, and what was removed.', teaser: 'What is new, what was repaired, and what was removed.', related: ['making-of.html', 'about.html'] },
  { ...about, file: 'gameplay.html', name: 'Gameplay video', title: 'Sawari Gameplay Video: 53 Seconds of Driving', h1: 'Gameplay video', description: 'A 53 second video from the running game Sawari: New York, London, Tokyo at night and Cairo, passengers, the garage, an accident and rain, with notes on each scene.', teaser: '53 seconds from the running game, with notes on each scene.', image: '/promo/poster.jpg', related: ['how-to-play.html', 'cities.html', 'vehicles.html'] },
  { ...about, file: 'faq.html', name: 'FAQ', title: 'Sawari FAQ: Common Questions Answered', h1: 'Common questions', description: 'Short answers about Sawari: cost, phones, offline play, saved progress, real maps, tips, fines, languages, ads and what to do when something does not work.', teaser: 'Short answers to common questions.', related: ['phones-and-offline.html', 'contact.html'] },
  { ...about, file: 'contact.html', name: 'Contact', title: 'Contact Sawari', h1: 'Contact', description: 'How to reach the maker of Sawari by e-mail or from inside the game, and what to write so that a fault can be found.', teaser: 'How to reach the maker, and what helps to find a fault.', related: ['faq.html', 'privacy.html'] },
  { ...about, file: 'privacy.html', name: 'Privacy', title: 'Privacy Policy – Sawari', h1: 'Privacy policy', description: 'What Sawari stores on your device, what is sent to others, how Google Tag Manager, Firebase and AdSense are used, and which choices you have.', teaser: 'What is stored, what is sent, and your choices.' },
  { ...about, file: 'terms.html', name: 'Terms', title: 'Terms of Use – Sawari', h1: 'Terms of use', description: 'The terms for playing Sawari: play money without real value, fair use, rights to the game and to the map data, and liability.', teaser: 'The terms for playing.' },
  { file: '404.html', name: 'Not found', title: 'Page not found – Sawari', h1: 'This page does not exist', description: 'There is no page at this address.', teaser: '', kind: 'page', published: first, updated: first, noindex: true, related: ['guide.html', 'cities.html', 'faq.html'] },
];

/** Question and answer. Answers may hold links. */
export const FAQ: [string, string][] = [
  ['What is Sawari?', 'Sawari is a free 3D taxi game that runs in the browser. You pick up passengers in New York, London, Tokyo and Cairo, follow the route, keep to the local side of the road, and spend your fares on nine vehicles, upgrades and paint.'],
  ['Do I have to download or pay for anything?', 'No. Open the game and press Drive. There is nothing to buy with real money. You can install the game from the browser if you like.'],
  ['Does it work on phones?', 'Yes. The game is always shown in landscape. If you hold the phone upright, the picture lies on its side, so you turn the phone in your hands. More in <a href="/controls.html">Controls</a>.'],
  ['It is slow on my phone. What can I do?', 'Leave the quality on automatic for a few minutes, because the game measures your phone and changes the detail by itself. If that is not enough, choose Lowest under Settings, Graphics. More in <a href="/phones-and-offline.html">Slow phones and offline</a>.'],
  ['Are the cities real?', 'The streets, one-way rules and building outlines come from open map data by OpenStreetMap contributors and the Overture Maps Foundation, for about 1 km around the centre of each city. Shop names, facades, road widths and many building heights are invented, and the ground is flat.'],
  ['Can I drive from inside the car?', 'Yes. Choose Inside under Settings, Camera, or press C until you sit in the driver’s seat. Dials, mirrors, fare meter and route screen work there.'],
  ['How do I get tips?', 'A satisfaction of 85% or more adds an 18% tip, 65% or more adds 8%, and arriving in time adds 10%. Knocks and offences lower satisfaction. <a href="/earn-more.html">Earning more</a> has worked examples.'],
  ['Are there traffic rules?', 'Yes. Red lights, speed limits, the local side of the road and one-way streets count. You hear a warning first, then pay a small fine; the third fine in a ride brings the police. In the settings you can choose warnings only.'],
  ['What happens after an accident?', 'The car is damaged and drives worse until you repair it. If somebody is hurt, an ambulance comes, and the police stop you and take a fine from your play money.'],
  ['Can I play offline?', 'Yes, after a first visit with a connection. Metro Central is stored by itself; London, Tokyo and Cairo have to be downloaded once under Cities.'],
  ['Where is my progress saved?', 'In your browser on this device. Clearing the browser’s data for this site deletes it, and it does not move to another device.'],
  ['Which languages are there?', 'The game itself speaks English, Spanish, French, Arabic and Japanese. These information pages are in English only.'],
  ['Is there advertising?', 'Never while you drive, and not in the menus of the game. Information pages may show one marked advertisement below the text.'],
  ['Who makes Sawari?', `${AUTHOR}. The <a href="/contact.html">contact page</a> says how to write.`],
];
