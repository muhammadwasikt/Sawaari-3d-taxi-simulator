/** Privacy and terms for the build that has no page of its own around it (`CLOSED`). They say what holds for that build only. */
type Text = [heading: string, words: string][];

export const CLOSED_PRIVACY: Text = [
  ['In short', 'This version of Sawari sends nothing to its maker. It has no account of its own, no form and no counting of visits. The only thing it asks for outside its own folder is the script of the portal CrazyGames, on which it is played.'],
  ['What is stored on your device', 'The game keeps your progress, vehicles, play money, ride history and settings in your browser (localStorage and IndexedDB). This is needed for the game. Your progress (not your settings) is also given to CrazyGames, which keeps it with your account there if you have one, so that you find it again on another device. You delete what is on your device by clearing the data for this site in your browser. If the browser allows no storage, the game runs all the same and forgets everything when it is closed.'],
  ['The site you play on', 'The game is delivered by CrazyGames, whose page you see around it. The game loads the script of that portal from sdk.crazygames.com. Through it the portal learns when the game loads and when you drive or pause, can switch off its sound, and may show an advertisement of its own between two rides. What the portal and its advertisers do then is up to them, not to the game. If the script is blocked, the game runs all the same. The portal has its own rules for privacy; please read them there.'],
  ['Tilt steering', 'If you choose to steer by turning the phone, the game reads the sensor while you drive. The readings are used at once and not stored.'],
];

export const CLOSED_TERMS: Text = [
  ['Who makes it', 'Sawari is made by Muhammad Wasi Imran Khatri.'],
  ['Play money', 'Credits, fares, fines, levels and vehicles exist only in the game. They are shown with the signs of real currencies for the sake of the scene, but they have no value outside it and cannot be bought, sold or paid out.'],
  ['A game, not a lesson and not a map', 'The cities are simplified and partly invented, and the traffic rules are those of a game. Do not use Sawari to find your way or to learn to drive. Never play while driving a real vehicle.'],
  ['Your progress', 'Progress is stored on your device and, where the portal allows it, with CrazyGames. It can be lost when browser data is cleared, when a device fails, or when the game changes. There is no claim to have it restored.'],
  ['Rights', 'The game, its models, pictures and texts belong to the maker or are used under free licences. The map data belongs to its contributors: © OpenStreetMap contributors and Overture Maps Foundation. The city files may be used by anybody under the Open Database License. Other licences are listed under Credits.'],
  ['Availability and liability', 'The game is offered as it is. It may change, have faults, or be unavailable. As far as the law allows, the maker is not liable for damage from its use. Rights that the law gives you as a consumer are not affected.'],
];
