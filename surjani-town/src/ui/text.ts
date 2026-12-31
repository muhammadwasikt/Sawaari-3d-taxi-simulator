import { settings, type Language } from '../core/settings.ts';
import { useCell } from '../core/store.ts';

const text = {
  title: ['Surjani Town', 'سرجانی ٹاؤن', 'Surjani Town'],
  sector: ['Sector', 'سیکٹر', 'Sector'],
  tagline: ['Karachi ka apna mohalla, apni kahani', 'کراچی کا اپنا محلہ، اپنی کہانی', 'A Karachi neighbourhood, on foot and on wheels'],
  loading: ['Mohalla tayyar ho raha hai', 'محلہ تیار ہو رہا ہے', 'Getting the neighbourhood ready'],
  play: ['Khelo', 'کھیلیں', 'Play'],
  resume: ['Wapas khelo', 'واپس کھیلیں', 'Resume'],
  pause: ['Ruka hua', 'رکا ہوا', 'Paused'],
  map: ['Naqsha', 'نقشہ', 'Map'],
  settings: ['Settings', 'ترتیبات', 'Settings'],
  credits: ['Shukriya', 'شکریہ', 'Credits'],
  back: ['Wapas', 'واپس', 'Back'],
  language: ['Zuban', 'زبان', 'Language'],
  graphics: ['Graphics', 'گرافکس', 'Graphics'],
  auto: ['Khud', 'خودکار', 'Auto'],
  low: ['Halki', 'ہلکی', 'Low'],
  medium: ['Darmiyani', 'درمیانی', 'Medium'],
  high: ['Achhi', 'اچھی', 'High'],
  ultra: ['Behtareen', 'بہترین', 'Ultra'],
  look: ['Camera ki raftar', 'کیمرے کی رفتار', 'Camera speed'],
  invert: ['Camera ulta', 'کیمرہ الٹا', 'Invert camera'],
  buttons: ['Button ka size', 'بٹن کا سائز', 'Button size'],
  lefty: ['Buttons bayen taraf', 'بٹن بائیں طرف', 'Buttons on the left'],
  run: ['Daur', 'دوڑ', 'Run'],
  jump: ['Kood', 'کود', 'Jump'],
  getIn: ['Baitho', 'بیٹھیں', 'Get in'],
  getOut: ['Utro', 'اتریں', 'Get out'],
  slower: ['Pehle gari roko', 'پہلے گاڑی روکیں', 'Stop first'],
  noRoom: ['Yahan utarne ki jagah nahi', 'یہاں اترنے کی جگہ نہیں', 'No room to get out here'],
  brake: ['Brake', 'بریک', 'Brake'],
  horn: ['Horn', 'ہارن', 'Horn'],
  sound: ['Awaz', 'آواز', 'Sound'],
  error: ['Kuch kharab ho gaya', 'کچھ خراب ہو گیا', 'Something went wrong'],
  retry: ['Dobara koshish', 'دوبارہ کوشش', 'Try again'],
  turn: ['Phone ko leta kar pakrein to aur achha dikhega', 'فون کو لیٹا کر پکڑیں تو اور اچھا دکھے گا', 'It looks better with the phone on its side'],
  keys: ['WASD chalna · Shift daurna · Space koodna · E baithna · H horn · M naqsha · Esc rukna', 'WASD چلنا · Shift دوڑنا · Space کودنا · E بیٹھنا · H ہارن · M نقشہ · Esc رکنا', 'WASD walk · Shift run · Space jump · E get in · H horn · M map · Esc pause'],
  touch: ['Bayan angootha chalne ke liye, dayan dekhne ke liye', 'بایاں انگوٹھا چلنے کے لیے، دایاں دیکھنے کے لیے', 'Left thumb walks, right thumb looks'],
  mapData: ['Naqshe ka data', 'نقشے کا ڈیٹا', 'Map data'],
  art: ['Tasveerein aur log', 'تصویریں اور لوگ', 'Art and people'],
  fronts: ['Ghar ki jagah aur sarkein asli naqshe se hain; har ghar ka chehra asli nahi.', 'گھروں کی جگہ اور سڑکیں اصلی نقشے سے ہیں؛ ہر گھر کا چہرہ اصلی نہیں۔', 'Streets and the places of houses follow the real map; the face of each house does not.'],
} satisfies Record<string, [string, string, string]>;

export type Word = keyof typeof text;
const COLUMN: Record<Language, number> = { roman: 0, urdu: 1, english: 2 };
export const say = (w: Word, l: Language): string => text[w][COLUMN[l]];
export function useText(): (w: Word) => string {
  const { language } = useCell(settings);
  return (w) => say(w, language);
}
