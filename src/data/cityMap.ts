import { asset } from '../config/paths';
import type { CityGeographyData, CityMapFile, RoadClass, RoadNode, RoadSegment } from '../types';
import { computeGeographyChecksum } from './cities';

export const CITY_MAP_VERSION = 3;
const CROSSING_DEPTH_M = 5;

export function cityMapUrl(cityId: string): string {
  return asset(`assets/cities/${cityId}.json`);
}

function roadClassFor(rank: number, oneWay: boolean): RoadClass {
  if (oneWay) return 'oneway';
  return rank >= 5 ? 'boulevard' : rank >= 3 ? 'avenue' : 'street';
}

/** Expands a compact map file into the road graph data the game plays on. */
export function decodeCityMap(file: CityMapFile): CityGeographyData {
  const roads = file.roads.map(([from, to, rank, width, oneWay, speed, name, line]) => ({
    from, to, rank, width: width / 10, oneWay: oneWay === 1, speed, name: file.names[name],
    points: line.map((v) => v / 10),
  }));
  const shortest = file.nodes.map(() => Infinity);
  const neighbours = file.nodes.map((): number[] => []);
  for (const r of roads) {
    let length = 0;
    for (let i = 2; i < r.points.length; i += 2) {
      length += Math.hypot(r.points[i] - r.points[i - 2], r.points[i + 1] - r.points[i - 1]);
    }
    for (const [n, other] of [[r.from, r.to], [r.to, r.from]]) {
      shortest[n] = Math.min(shortest[n], length);
      neighbours[n].push(other);
    }
  }

  // Junctions of unnamed lanes borrow the nearest street name
  const labels = file.nodes.map((n) => n[5]);
  let queue = labels.flatMap((l, i) => (l ? [i] : []));
  while (queue.length > 0) {
    const next: number[] = [];
    for (const i of queue) {
      for (const j of neighbours[i]) {
        if (labels[j]) continue;
        labels[j] = labels[i].startsWith('Near ') ? labels[i] : `Near ${labels[i].split(' / ')[0]}`;
        next.push(j);
      }
    }
    queue = next;
  }

  const nodes: RoadNode[] = file.nodes.map(([x, z, r, signal, axis], i) => {
    const crossingAt = r / 10;
    // Cars stop before the crossing, so signal junctions reach out past it
    const radius = signal ? Math.min(shortest[i] * 0.4, crossingAt + CROSSING_DEPTH_M) : crossingAt;
    return {
      id: `j${i}`,
      x: x / 10,
      z: z / 10,
      elevation: 0,
      hasTrafficLight: signal === 1,
      label: labels[i] || 'Side street',
      radius,
      signalAxisRad: axis,
      crossingAt,
    };
  });
  const segments: RoadSegment[] = roads.map((r, i) => {
    // The line may stop a few centimetres off the rounded junction centre
    const points = [...r.points];
    [points[0], points[1]] = [nodes[r.from].x, nodes[r.from].z];
    [points[points.length - 2], points[points.length - 1]] = [nodes[r.to].x, nodes[r.to].z];
    return {
      id: `s${i}`,
      from: `j${r.from}`,
      to: `j${r.to}`,
      roadClass: roadClassFor(r.rank, r.oneWay),
      lanes: Math.max(1, Math.round(r.width / 3.3 / (r.oneWay ? 1 : 2))),
      width: r.width,
      speedLimitKmh: r.speed,
      oneWay: r.oneWay,
      name: r.name || 'Side street',
      points,
      rank: r.rank,
    };
  });

  const data: Omit<CityGeographyData, 'checksum'> = {
    version: CITY_MAP_VERSION,
    cityId: file.city,
    boundsRadius: file.half + 60,
    nodes,
    segments,
    buildings: [],
    landmarks: [],
    map: file,
  };
  return { ...data, checksum: computeGeographyChecksum(data) };
}

export async function fetchCityMap(cityId: string, signal?: AbortSignal): Promise<CityGeographyData> {
  const response = await fetch(cityMapUrl(cityId), { signal });
  if (!response.ok) throw new Error(`City map could not be downloaded (${response.status}).`);
  const file = (await response.json()) as CityMapFile;
  if (file.format !== 1 || file.city !== cityId) throw new Error('City map file is not valid.');
  return decodeCityMap(file);
}
