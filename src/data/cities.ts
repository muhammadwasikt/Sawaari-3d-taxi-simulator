import type {
  BuildingCategory,
  BuildingFootprint,
  CityDefinition,
  CityGeographyData,
  CityLandmark,
  RoadNode,
  RoadSegment,
} from '../types';

export const GLOBAL_CITIES: CityDefinition[] = [
  {
    id: 'metro_central',
    name: 'New York',
    country: 'United States',
    regionLabel: 'North America · Drives on the right',
    coordinates: { lat: 40.7484, lon: -73.9857 },
    drivingSide: 'right',
    currencySymbol: '$',
    currencyCode: 'USD',
    currencyRate: 1.0,
    bundledOffline: true,
    estimatedSizeKb: 285,
    description:
      'Midtown Manhattan street grid with real building footprints, one-way avenues and high-rise blocks.',
    trafficDensityFactor: 1.2,
    pedestrianDensityFactor: 1.0,
    palette: {
      skyTop: '#2b5876',
      skyHorizon: '#b9d4e8',
      fogColor: '#b9d4e8',
      asphalt: '#565658',
      sidewalk: '#b8b2a6',
      buildingTones: ['#a8866b', '#b9ad9a', '#8c5f4c', '#9a958c', '#cdc4b2', '#7d6a5b'],
      accentColor: '#f59e0b',
      foliageColor: '#5a8f3c',
    },
    pedestrianOutfitColors: ['#2563eb', '#dc2626', '#0f766e', '#7c3aed', '#d97706', '#334155'],
    taxiPlatePrefix: 'NYC',
    sourceAttribution: '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)',
  },
  {
    id: 'london_thames',
    name: 'London',
    country: 'United Kingdom',
    regionLabel: 'Europe · Drives on the left',
    coordinates: { lat: 51.5072, lon: -0.1276 },
    drivingSide: 'left',
    currencySymbol: '£',
    currencyCode: 'GBP',
    currencyRate: 0.79,
    bundledOffline: false,
    estimatedSizeKb: 306,
    description:
      'Streets around Trafalgar Square and the Thames, with left-side traffic and stone-toned blocks.',
    trafficDensityFactor: 1.1,
    pedestrianDensityFactor: 1.1,
    palette: {
      skyTop: '#475569',
      skyHorizon: '#cbd5e1',
      fogColor: '#cbd5e1',
      asphalt: '#525456',
      sidewalk: '#b5afa2',
      buildingTones: ['#d3c9b4', '#a98467', '#e0d9c8', '#8f6a55', '#bfb39d', '#cfc8ba'],
      accentColor: '#111827',
      foliageColor: '#4f8638',
      air: 'soft',
    },
    pedestrianOutfitColors: ['#1e293b', '#7f1d1d', '#1e3a8a', '#3f6212', '#78350f', '#475569'],
    taxiPlatePrefix: 'LDN',
    sourceAttribution: '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)',
  },
  {
    id: 'tokyo_shibuya',
    name: 'Tokyo Shibuya',
    country: 'Japan',
    regionLabel: 'East Asia · Drives on the left',
    coordinates: { lat: 35.6595, lon: 139.7004 },
    drivingSide: 'left',
    currencySymbol: '¥',
    currencyCode: 'JPY',
    currencyRate: 145,
    bundledOffline: false,
    estimatedSizeKb: 381,
    description:
      'Real Shibuya streets and buildings: narrow lanes, an elevated expressway, towers and bright signs.',
    trafficDensityFactor: 1.2,
    pedestrianDensityFactor: 1.25,
    palette: {
      skyTop: '#1e3a5f',
      skyHorizon: '#a5c4df',
      fogColor: '#a5c4df',
      asphalt: '#535558',
      sidewalk: '#bab5aa',
      buildingTones: ['#c9c4b8', '#a9a59c', '#d8d5cd', '#9c8f80', '#b5b9ba', '#8d8a86'],
      accentColor: '#10b981',
      foliageColor: '#5d9040',
    },
    pedestrianOutfitColors: ['#8aa8cc', '#e2e8f0', '#1e293b', '#334155', '#475569', '#64748b'],
    taxiPlatePrefix: 'TYO',
    sourceAttribution: '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)',
  },
  {
    id: 'cairo_nile',
    name: 'Cairo',
    country: 'Egypt',
    regionLabel: 'North Africa · Drives on the right',
    coordinates: { lat: 30.0444, lon: 31.2357 },
    drivingSide: 'right',
    currencySymbol: 'E£',
    currencyCode: 'EGP',
    currencyRate: 48,
    bundledOffline: false,
    estimatedSizeKb: 203,
    description:
      'Downtown Cairo around Tahrir Square and the Nile bank, with palm-lined main roads.',
    trafficDensityFactor: 1.2,
    pedestrianDensityFactor: 1.05,
    palette: {
      skyTop: '#1e6091',
      skyHorizon: '#f2d0a4',
      fogColor: '#ebd4b4',
      asphalt: '#4d5054',
      sidewalk: '#cfc0a8',
      buildingTones: ['#c8b08e', '#b69c7a', '#d6c1a3', '#a68b6b', '#cbb598'],
      accentColor: '#0284c7',
      foliageColor: '#5c8f38',
      air: 'dusty',
    },
    pedestrianOutfitColors: ['#0284c7', '#b45309', '#f8fafc', '#15803d', '#6d28d9', '#334155'],
    taxiPlatePrefix: 'CAI',
    sourceAttribution: '© OpenStreetMap contributors, Overture Maps Foundation (ODbL)',
  },
];

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function computeGeographyChecksum(data: Omit<CityGeographyData, 'checksum'>): string {
  const summary = `${data.cityId}:${data.version}:${data.nodes.length}:${data.segments.length}:${data.buildings.length}`;
  let hash = 2166136261;
  for (let i = 0; i < summary.length; i++) {
    hash ^= summary.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Cities that use real map data. The generated layout stays as an offline fallback. */
export const MAPPED_CITY_IDS: ReadonlySet<string> = new Set([
  'metro_central',
  'london_thames',
  'tokyo_shibuya',
  'cairo_nile',
]);

export function getCityDefinition(cityId: string): CityDefinition {
  return GLOBAL_CITIES.find((c) => c.id === cityId) ?? GLOBAL_CITIES[0];
}

const CITY_DISTRICT_LABELS: Record<string, string[]> = {
  metro_central: [
    'Grand Station', 'Midtown Plaza', 'Harbor Market', 'Civic Center', 'North Gate',
    'Commerce Row', 'Museum Mile', 'Riverside Park', 'Union Square', 'Tech Exchange',
    'Artisan Alley', 'Crown Hotel', 'Central Terminal', 'Library Square', 'Oakwood',
    'West End', 'East Pier', 'Summit Tower', 'Foundry', 'Beacon Hill',
    'Parkside', 'Lexington Cross', 'Botanical', 'Skyline', 'Old Depot',
  ],
  london_thames: [
    'Westminster Cross', 'Embankment', 'Fleet Street', 'Covent Row', 'Borough Gate',
    'Soho Square', 'Strand Exchange', 'Regent Circus', 'Temple Bar', 'Bank Junction',
    'Piccadilly', 'Holborn Viaduct', 'Southbank', 'Chelsea Reach', 'Kensington',
    'Mayfair', 'Bloomsbury', 'Charing Yard', 'Clerkenwell', 'Tower Approach',
    'Vauxhall', 'Victoria', 'Paddington', 'Waterloo', 'Greenwich',
  ],
  tokyo_shibuya: [
    'Scramble Crossing', 'Meiji Avenue', 'Omotesando', 'Harajuku Gate', 'Aoyama Plaza',
    'Daikanyama', 'Ebisu Garden', 'Sakura Dori', 'Dogenzaka', 'Center Gai',
    'Yoyogi Park', 'Roppongi West', 'Akasaka', 'Shinjuku South', 'Koen Dori',
    'Miyamasuzaka', 'Jingumae', 'Kamiyamacho', 'Tomigaya', 'Sendagaya',
    'Azabu', 'Shinagawa', 'Meguro', 'Hiroo', 'Minami',
  ],
  cairo_nile: [
    'Tahrir Plaza', 'Nile Corniche', 'Zamalek Bridge', 'Opera Square', 'Khan Market',
    'Garden City', 'Qasr El Nil', 'Ramses Terminal', 'Citadel View', 'Azhar Gate',
    'Dokki', 'Maadi North', 'Mohandessin', 'Heliopolis', 'Al-Muizz',
    'Bab El-Louq', 'Roda Island', 'Gezira Club', 'Abdeen Palace', 'Bulaq',
    'Shubra', 'Nasr Avenue', 'Giza Quay', 'Manial', 'Salah Salem',
  ],
};

const CITY_STREET_NAMES: Record<string, string[]> = {
  metro_central: ['Broadway Ave', '5th Boulevard', 'Parkway St', 'Harbor Dr', 'Liberty Way', 'Lexington Ave', 'Market St', 'Summit Rd'],
  london_thames: ['The Strand', 'Victoria St', 'Fleet Way', 'Regent Ave', 'Oxford Rd', 'Whitehall', 'Piccadilly', 'Thames Quay'],
  tokyo_shibuya: ['Meiji Dori', 'Aoyama Dori', 'Dogenzaka St', 'Omotesando', 'Inokashira Rd', 'Koen Dori', 'Roppongi St', 'Sakura Way'],
  cairo_nile: ['Corniche El-Nil', 'Qasr El-Nil St', '26th July Ave', 'Talaat Harb', 'Al-Azhar Rd', 'El-Tahrir St', 'Giza Ave', 'Ramses Blvd'],
};

/**
 * Generates a fictional modular city road graph (not map data) with roundabouts, bridge corridors,
 * diverse urban districts (houses, apartments, shops, offices, hotels, petrol stations, parking lots),
 * and landmarks.
 */
export function buildCityGeography(cityId: string): CityGeographyData {
  const city = getCityDefinition(cityId);
  const seedMap: Record<string, number> = {
    metro_central: 104729,
    london_thames: 224737,
    tokyo_shibuya: 350377,
    cairo_nile: 479001,
  };
  const rng = seededRandom(seedMap[city.id] ?? 918273);

  const gridCols = 5;
  const gridRows = 5;
  const blockStep = city.id === 'london_thames' ? 76 : city.id === 'tokyo_shibuya' ? 78 : 82;
  const halfSpan = ((gridCols - 1) * blockStep) / 2;

  const labels = CITY_DISTRICT_LABELS[city.id] ?? CITY_DISTRICT_LABELS.metro_central;
  const streetNames = CITY_STREET_NAMES[city.id] ?? CITY_STREET_NAMES.metro_central;

  const nodes: RoadNode[] = [];
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r * gridCols + c;
      const jitterScale = city.id === 'london_thames' ? 3.5 : city.id === 'cairo_nile' ? 2.8 : 0;
      const isCenterOrRoundabout = (r === 2 && c === 2) || (r === 2 && c === 1);
      const jx = isCenterOrRoundabout ? 0 : (rng() - 0.5) * jitterScale;
      const jz = isCenterOrRoundabout ? 0 : (rng() - 0.5) * jitterScale;
      const x = -halfSpan + c * blockStep + jx;
      const z = -halfSpan + r * blockStep + jz;
      const isRoundabout = r === 2 && c === 1;
      const hasTrafficLight = !isRoundabout && r > 0 && r < gridRows - 1 && c > 0 && c < gridCols - 1;
      nodes.push({
        id: `n_${r}_${c}`,
        x: Math.round(x * 10) / 10,
        z: Math.round(z * 10) / 10,
        elevation: 0,
        hasTrafficLight,
        isRoundabout,
        label: labels[idx % labels.length],
      });
    }
  }

  const segments: RoadSegment[] = [];
  const getNode = (r: number, c: number) => nodes[r * gridCols + c];
  const bridgeSegmentIds: string[] = [];

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const nA = getNode(r, c);
      if (c + 1 < gridCols) {
        const nB = getNode(r, c + 1);
        const isBoulevard = r === 2;
        const isBridge = r === 2 && c === 3;
        const isOneWay = !isBoulevard && r === 1 && city.id !== 'metro_central';
        const segId = `seg_h_${r}_${c}`;
        if (isBridge) bridgeSegmentIds.push(segId);
        segments.push({
          id: segId,
          from: isOneWay && c % 2 === 1 ? nB.id : nA.id,
          to: isOneWay && c % 2 === 1 ? nA.id : nB.id,
          roadClass: isBridge ? 'bridge' : isBoulevard ? 'boulevard' : isOneWay ? 'oneway' : 'avenue',
          lanes: isBoulevard ? 2 : 1,
          width: isBoulevard ? 15.0 : 12.0,
          speedLimitKmh: isBoulevard ? 60 : 50,
          oneWay: isOneWay,
          name: isBridge ? `${streetNames[r % streetNames.length]} Bridge` : streetNames[r % streetNames.length],
        });
      }
      if (r + 1 < gridRows) {
        const nB = getNode(r + 1, c);
        const isBoulevard = c === 2;
        const isOneWay = !isBoulevard && c === 3 && city.id === 'london_thames';
        segments.push({
          id: `seg_v_${r}_${c}`,
          from: nA.id,
          to: nB.id,
          roadClass: isBoulevard ? 'boulevard' : isOneWay ? 'oneway' : 'street',
          lanes: isBoulevard ? 2 : 1,
          width: isBoulevard ? 15.0 : 12.0,
          speedLimitKmh: isBoulevard ? 60 : 45,
          oneWay: isOneWay,
          name: streetNames[(c + 4) % streetNames.length],
        });
      }
    }
  }

  const roundaboutNode = getNode(2, 1);
  const roundaboutCenter = {
    x: roundaboutNode.x,
    z: roundaboutNode.z,
    radius: 13.5,
  };

  // Generate diverse urban blocks strictly inside road boundaries
  const buildings: BuildingFootprint[] = [];
  const coreCategories: BuildingCategory[] = [
    'commercial',
    'apartment',
    'office',
    'hotel',
    'shop',
  ];

  for (let r = 0; r < gridRows - 1; r++) {
    for (let c = 0; c < gridCols - 1; c++) {
      const nw = getNode(r, c);
      const ne = getNode(r, c + 1);
      const sw = getNode(r + 1, c);
      const se = getNode(r + 1, c + 1);

      const minX = Math.max(nw.x, sw.x) + 13.0;
      const maxX = Math.min(ne.x, se.x) - 13.0;
      const minZ = Math.max(nw.z, ne.z) + 13.0;
      const maxZ = Math.min(sw.z, se.z) - 13.0;

      const blockW = maxX - minX;
      const blockD = maxZ - minZ;
      if (blockW < 18 || blockD < 18) continue;

      // Leave central plaza open on block (1,2) for the signature landmark
      if (r === 1 && c === 2) {
        continue;
      }

      const subCols = 2;
      const subRows = 2;
      const lotW = blockW / subCols;
      const lotD = blockD / subRows;

      for (let sr = 0; sr < subRows; sr++) {
        for (let sc = 0; sc < subCols; sc++) {
          const cx = minX + (sc + 0.5) * lotW;
          const cz = minZ + (sr + 0.5) * lotD;
          const w = lotW * (0.72 + rng() * 0.14);
          const d = lotD * (0.72 + rng() * 0.14);

          const distFromCenter = Math.hypot(cx, cz);
          const isOuterRing = r === 0 || r === gridRows - 2 || c === 0 || c === gridCols - 2;

          let category: BuildingCategory;
          if (r === 2 && c === 0 && sr === 0 && sc === 1) {
            category = 'petrol_station';
          } else if (r === 0 && c === 2 && sr === 1 && sc === 1) {
            category = 'petrol_station';
          } else if ((r === 1 && c === 1 && sr === 1 && sc === 1) || (r === 2 && c === 2 && sr === 0 && sc === 0)) {
            category = 'parking';
          } else if (isOuterRing && (r + c + sr + sc) % 2 === 0) {
            category = 'house';
          } else {
            category = coreCategories[(r * 3 + c * 2 + sr + sc) % coreCategories.length];
          }

          const heightScale =
            city.id === 'tokyo_shibuya'
              ? 1.25
              : city.id === 'metro_central'
                ? 1.15
                : city.id === 'london_thames'
                  ? 0.8
                  : 0.85;

          let height: number;
          if (category === 'house') {
            height = Math.round(6 + rng() * 3.5);
          } else if (category === 'shop') {
            height = Math.round((8 + rng() * 6) * heightScale);
          } else if (category === 'petrol_station') {
            height = 5.6;
          } else if (category === 'parking') {
            height = 0.6;
          } else {
            const baseHeight = distFromCenter < 95 ? 20 + rng() * 32 : 12 + rng() * 16;
            height = Math.round(baseHeight * heightScale);
          }

          buildings.push({
            id: `bld_${r}_${c}_${sr}_${sc}`,
            x: Math.round(cx * 10) / 10,
            z: Math.round(cz * 10) / 10,
            width: Math.round(w * 10) / 10,
            depth: Math.round(d * 10) / 10,
            height,
            category,
            rotationY: 0,
            styleSeed: Math.floor(rng() * 10000),
          });
        }
      }
    }
  }

  const plazaCenter = {
    x: (getNode(1, 2).x + getNode(2, 3).x) / 2,
    z: (getNode(1, 2).z + getNode(2, 3).z) / 2,
  };

  const landmarks: CityLandmark[] = [
    {
      id: `${city.id}_landmark_main`,
      name:
        city.id === 'london_thames'
          ? 'Thames Clock Spire'
          : city.id === 'tokyo_shibuya'
            ? 'Shibuya Sky Needle'
            : city.id === 'cairo_nile'
              ? 'Nile Citadel Arch'
              : 'Metro Spire',
      x: Math.round(plazaCenter.x * 10) / 10,
      z: Math.round(plazaCenter.z * 10) / 10,
      kind:
        city.id === 'london_thames'
          ? 'tower'
          : city.id === 'cairo_nile'
            ? 'arch'
            : city.id === 'tokyo_shibuya'
              ? 'tower'
              : 'dome',
      height: city.id === 'london_thames' ? 68 : 74,
      accentHex: city.palette.accentColor,
    },
  ];

  const payloadWithoutChecksum: Omit<CityGeographyData, 'checksum'> = {
    version: 2,
    cityId: city.id,
    boundsRadius: halfSpan + 48,
    roundaboutCenter,
    bridgeSegmentIds,
    nodes,
    segments,
    buildings,
    landmarks,
  };

  return {
    ...payloadWithoutChecksum,
    checksum: computeGeographyChecksum(payloadWithoutChecksum),
  };
}
