/** What the game is, in the same words on the start page, in the menu, in llms.txt and in the data for search engines. */
export const HEADING = 'Free 3D taxi simulator game in New York, London, Tokyo and Cairo';

export const SUMMARY =
  'Sawari is a free 3D taxi simulator that runs in the browser, without a download or an account. You drive through districts of New York, London, Tokyo and Cairo built on real street maps, pick up passengers, follow the traffic rules, and spend your fares on nine vehicles, from a hatchback to a tuk-tuk.';

export const DETAILS =
  'Red lights, speed limits and one-way streets count, for you and for everybody else. Steer with keys, arrows, a wheel under your thumb, or by turning the phone. There is nothing to buy, and it works offline after the first visit.';

/** The same without what only holds on the site. */
export const CLOSED_DETAILS = DETAILS.replace(', and it works offline after the first visit', '');

/** Ways from the start page into the guides. */
export const HOME_LINKS: [string, string][] = [
  ['/how-to-play.html', 'How to play'],
  ['/cities.html', 'The four cities compared'],
  ['/city-new-york.html', 'New York taxi guide'],
  ['/city-london.html', 'London taxi guide'],
  ['/city-tokyo.html', 'Tokyo taxi guide'],
  ['/city-cairo.html', 'Cairo taxi guide'],
  ['/vehicles.html', 'All nine vehicles'],
  ['/tuk-tuk.html', 'Driving the tuk-tuk'],
  ['/earn-more.html', 'Fares and tips'],
  ['/traffic-rules.html', 'Traffic rules and police'],
  ['/taxi-rules.html', 'Real taxi rules in the four cities'],
  ['/controls.html', 'Wheel, tilt or keys'],
  ['/phones-and-offline.html', 'Slow phones and offline play'],
  ['/making-of.html', 'How the cities were made'],
  ['/gameplay.html', 'Gameplay video'],
  ['/faq.html', 'Common questions'],
  ['/about.html', 'Who makes it'],
];
