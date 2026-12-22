import type { LanguageCode } from '../types';

type Strings = Record<string, [en: string, es: string, fr: string, ar: string, ja: string]>;

/** Text added with the new menus. `{x}` marks a value filled in at run time. */
const TEXT = {
  garage: ['Garage', 'Garaje', 'Garage', 'المرآب', 'ガレージ'],
  back: ['Back', 'Atrás', 'Retour', 'رجوع', '戻る'],
  level: ['Level {n}', 'Nivel {n}', 'Niveau {n}', 'المستوى {n}', 'レベル {n}'],
  prevCar: ['Previous vehicle', 'Vehículo anterior', 'Véhicule précédent', 'المركبة السابقة', '前の車両'],
  nextCar: ['Next vehicle', 'Vehículo siguiente', 'Véhicule suivant', 'المركبة التالية', '次の車両'],
  driving: ['You drive this', 'Lo conduces', 'Vous la conduisez', 'هذه سيارتك الحالية', '運転中の車両'],
  owned: ['Owned', 'Tuyo', 'Possédé', 'مملوكة', '所有済み'],
  lockedAt: ['Unlocks at level {n}', 'Se desbloquea en el nivel {n}', 'Débloqué au niveau {n}', 'تُفتح عند المستوى {n}', 'レベル {n} で解除'],
  buyFor: ['Buy for {price}', 'Comprar por {price}', 'Acheter pour {price}', 'شراء مقابل {price}', '{price} で購入'],
  missing: ['{price} short', 'Faltan {price}', 'Il manque {price}', 'ينقصك {price}', '{price} 足りません'],
  driveThis: ['Drive this car', 'Conducir este', 'Conduire celle-ci', 'قيادة هذه السيارة', 'この車を運転'],
  confirmBuy: ['Buy {name}?', '¿Comprar {name}?', 'Acheter {name} ?', 'شراء {name}؟', '{name} を購入しますか？'],
  price: ['Price', 'Precio', 'Prix', 'السعر', '価格'],
  walletNow: ['Wallet now', 'Saldo actual', 'Solde actuel', 'الرصيد الحالي', '現在の所持金'],
  walletAfter: ['After purchase', 'Tras la compra', 'Après achat', 'بعد الشراء', '購入後'],
  buy: ['Buy', 'Comprar', 'Acheter', 'شراء', '購入'],
  cancel: ['Cancel', 'Cancelar', 'Annuler', 'إلغاء', 'キャンセル'],
  bought: ['{name} is yours', '{name} es tuyo', '{name} est à vous', 'أصبحت {name} لك', '{name} を手に入れました'],
  nowDriving: ['Now driving {name}', 'Ahora conduces {name}', 'Vous conduisez {name}', 'تقود الآن {name}', '{name} に乗り換えました'],
  rideActive: [
    'Finish or cancel your ride before changing vehicles.',
    'Termina o cancela el viaje antes de cambiar de vehículo.',
    'Terminez ou annulez la course avant de changer de véhicule.',
    'أنهِ الرحلة أو ألغِها قبل تغيير السيارة.',
    '車両を変えるには、乗車を終えるかキャンセルしてください。',
  ],
  stats: ['Performance', 'Prestaciones', 'Performances', 'الأداء', '性能'],
  upgrades: ['Upgrades', 'Mejoras', 'Améliorations', 'الترقيات', 'アップグレード'],
  paint: ['Paint', 'Pintura', 'Peinture', 'الطلاء', '塗装'],
  repair: ['Repair', 'Reparar', 'Réparer', 'إصلاح', '修理'],
  speed: ['Top speed', 'Velocidad máx.', 'Vitesse max', 'السرعة القصوى', '最高速度'],
  acceleration: ['Acceleration', 'Aceleración', 'Accélération', 'التسارع', '加速'],
  handling: ['Handling', 'Manejo', 'Tenue de route', 'التحكم', 'ハンドリング'],
  braking: ['Braking', 'Frenado', 'Freinage', 'الفرملة', 'ブレーキ'],
  strength: ['Strength', 'Resistencia', 'Robustesse', 'المتانة', '耐久性'],
  seats: ['Seats', 'Plazas', 'Places', 'المقاعد', '座席'],
  fareBonus: ['Fare', 'Tarifa', 'Tarif', 'الأجرة', '運賃'],
  versus: ['Compared with your {name}', 'Comparado con tu {name}', 'Par rapport à votre {name}', 'مقارنة بسيارتك {name}', '{name} との比較'],
  engine: ['Engine', 'Motor', 'Moteur', 'المحرك', 'エンジン'],
  armor: ['Body strength', 'Carrocería', 'Carrosserie', 'هيكل مقوّى', '車体強化'],
  stage: ['Stage {n} of 3', 'Etapa {n} de 3', 'Niveau {n} sur 3', 'المرحلة {n} من 3', 'ステージ {n}/3'],
  maxed: ['Fully upgraded', 'Al máximo', 'Au maximum', 'مكتملة الترقية', '最大'],
  upgradeFor: ['Upgrade · {price}', 'Mejorar · {price}', 'Améliorer · {price}', 'ترقية · {price}', '強化 · {price}'],
  upgraded: ['{part} upgraded', '{part} mejorado', '{part} amélioré', 'تمت ترقية {part}', '{part} を強化しました'],
  applyPaint: ['Apply paint', 'Aplicar pintura', 'Appliquer', 'تطبيق الطلاء', '塗装を適用'],
  paintFree: ['Choose a colour to see it on the car. Painting is free.', 'Elige un color para verlo en el coche. Pintar es gratis.', 'Choisissez une couleur pour la voir sur la voiture. La peinture est gratuite.', 'اختر لوناً لتراه على السيارة. الطلاء مجاني.', '色を選ぶと車両で確認できます。塗装は無料です。'],
  painted: ['New paint applied', 'Pintura aplicada', 'Peinture appliquée', 'تم تطبيق الطلاء', '塗装しました'],
  condition: ['Condition', 'Estado', 'État', 'الحالة', '状態'],
  front: ['Front', 'Frontal', 'Avant', 'الأمام', '前部'],
  rear: ['Rear', 'Trasera', 'Arrière', 'الخلف', '後部'],
  left: ['Left side', 'Lado izquierdo', 'Côté gauche', 'الجانب الأيسر', '左側'],
  right: ['Right side', 'Lado derecho', 'Côté droit', 'الجانب الأيمن', '右側'],
  windshield: ['Windscreen', 'Parabrisas', 'Pare-brise', 'الزجاج الأمامي', 'フロントガラス'],
  repairFor: ['Repair everything · {price}', 'Reparar todo · {price}', 'Tout réparer · {price}', 'إصلاح الكل · {price}', 'すべて修理 · {price}'],
  noDamage: ['No damage. Nothing to repair.', 'Sin daños. Nada que reparar.', 'Aucun dommage. Rien à réparer.', 'لا أضرار ولا حاجة للإصلاح.', '損傷はありません。'],
  repaired: ['Repaired to 100%', 'Reparado al 100 %', 'Réparé à 100 %', 'تم الإصلاح بنسبة 100%', '100% まで修理しました'],
  dragHint: ['Drag to turn, pinch or scroll to zoom', 'Arrastra para girar, pellizca o desplaza para acercar', 'Glissez pour tourner, pincez ou défilez pour zoomer', 'اسحب للتدوير، وقرّب بإصبعين أو بالعجلة', 'ドラッグで回転、ピンチやスクロールで拡大'],
} satisfies Strings;

export type TextKey = keyof typeof TEXT;
const COLUMN: Record<LanguageCode, number> = { en: 0, es: 1, fr: 2, ar: 3, ja: 4 };

export function text(lang: LanguageCode, key: TextKey, values: Record<string, string | number> = {}): string {
  const line = TEXT[key][COLUMN[lang]] ?? TEXT[key][0];
  return line.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}
