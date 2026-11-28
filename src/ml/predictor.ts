import type {
  CorridorInfo,
  FilteredAggregation,
  OncfModelPayload,
  OncfTrip,
  PredictionInput,
  PredictionResult,
  SerializedTree,
  TrainComparisonItem,
  TripFilters,
} from '../types/oncf';

const PERIOD_ORDER: readonly string[] = [
  'Tôt le matin (05h-08h)',
  'Matin (09h-12h)',
  'Après-midi (13h-16h)',
  'Soirée (17h-20h)',
  'Nuit (21h-04h)',
];

const STOPS_ORDER: readonly string[] = ['direct', '1 arrêt', '2 arrêts', '3 arrêts', '4 arrêts'];

export function formatDuration(totalMinutes: number): string {
  const safeMins = Math.max(15, Math.round(totalMinutes));
  const hours = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function parseDateParts(dateStr: string): { day: number; month: number; weekday: number } {
  let year: number;
  let month: number;
  let day: number;

  if (dateStr.includes('/')) {
    const [d, m, y] = dateStr.split('/').map(Number);
    day = d;
    month = m;
    year = y;
  } else {
    const [y, m, d] = dateStr.split('-').map(Number);
    year = y;
    month = m;
    day = d;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  // Python datetime.weekday(): Monday=0 .. Sunday=6; JS getUTCDay(): Sunday=0 .. Saturday=6
  const weekday = (utcDate.getUTCDay() + 6) % 7;
  return { day, month, weekday };
}

export function computeArrivalTime(heureDepart: string, dureeMins: number): {
  arrHour: number;
  arrMin: number;
  formatted: string;
} {
  const [depH, depM] = heureDepart.split(':').map(Number);
  const totalStart = (Number.isFinite(depH) ? depH : 8) * 60 + (Number.isFinite(depM) ? depM : 0);
  const totalEnd = totalStart + Math.max(15, Math.round(dureeMins));
  const dayOffset = Math.floor(totalEnd / 1440);
  const minsOfDay = totalEnd % 1440;
  const arrHour = Math.floor(minsOfDay / 60);
  const arrMin = minsOfDay % 60;
  const hh = String(arrHour).padStart(2, '0');
  const mm = String(arrMin).padStart(2, '0');
  return {
    arrHour,
    arrMin,
    formatted: dayOffset > 0 ? `${hh}:${mm} (+${dayOffset}j)` : `${hh}:${mm}`,
  };
}

export function evaluateTree(tree: SerializedTree, features: readonly number[]): number {
  let nodeIdx = 0;
  while (tree.cl[nodeIdx] !== -1) {
    const featIdx = tree.f[nodeIdx];
    const threshold = tree.th[nodeIdx];
    const val = features[featIdx] ?? 0;
    nodeIdx = val <= threshold ? tree.cl[nodeIdx] : tree.cr[nodeIdx];
  }
  return tree.v[nodeIdx];
}

export function buildFeatureVector(model: OncfModelPayload, input: PredictionInput): number[] {
  const [depHourRaw, depMinRaw] = input.heureDepart.split(':').map(Number);
  const depHour = Number.isFinite(depHourRaw) ? depHourRaw : 8;
  const depMin = Number.isFinite(depMinRaw) ? depMinRaw : 0;

  const { day, month, weekday } = parseDateParts(input.dateVoyage);
  const arrival = computeArrivalTime(input.heureDepart, input.dureeMins);
  const safeDuration = Math.max(15, Math.round(input.dureeMins));
  const durHours = Math.floor(safeDuration / 60);
  const durMins = safeDuration % 60;

  const { encoders } = model;
  const valueByName: Record<string, number> = {
    Train_Type: encoders.train_type_map[input.trainType] ?? 0,
    Gare_Arrivee: encoders.arrivee_map[input.gareArrivee] ?? 0,
    Nb_Arrets: encoders.stops_map[input.nbArrets] ?? 0,
    Info_Supplementaire: encoders.info_map[input.infoSupplementaire] ?? 0,
    Jour_Voyage: day,
    Mois_Voyage: month,
    Jour_Semaine: weekday,
    Heure_Depart_h: depHour,
    Heure_Depart_m: depMin,
    Heure_Arrivee_h: arrival.arrHour,
    Heure_Arrivee_m: arrival.arrMin,
    Duree_heures: durHours,
    Duree_mins: durMins,
  };

  for (const station of encoders.depart_stations) {
    valueByName[`Depart_${station}`] = station === input.gareDepart ? 1 : 0;
  }

  return model.feature_names.map((name) => valueByName[name] ?? 0);
}

function predictRawTrees(model: OncfModelPayload, input: PredictionInput): number[] {
  const vector = buildFeatureVector(model, input);
  return model.trees.map((tree) => evaluateTree(tree, vector));
}

export function predictTicketPrice(model: OncfModelPayload, input: PredictionInput): PredictionResult {
  const treeOutputs = predictRawTrees(model, input);
  const mean = treeOutputs.reduce((acc, val) => acc + val, 0) / Math.max(1, treeOutputs.length);

  const sorted = [...treeOutputs].sort((a, b) => a - b);
  const lowIdx = Math.max(0, Math.floor(sorted.length * 0.1));
  const highIdx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));

  const arrival = computeArrivalTime(input.heureDepart, input.dureeMins);

  const corridor = findCorridor(model.corridors, input.gareDepart, input.gareArrivee);
  const candidateTypes = corridor
    ? corridor.train_types
    : Object.keys(model.encoders.train_type_map);

  const uniqueTypes = Array.from(new Set([...candidateTypes, input.trainType]));
  const trainComparison: TrainComparisonItem[] = uniqueTypes
    .map((tType) => {
      const outputs = predictRawTrees(model, { ...input, trainType: tType });
      const avg = outputs.reduce((acc, val) => acc + val, 0) / Math.max(1, outputs.length);
      return {
        trainType: tType,
        priceDh: Math.round(avg),
        isSelected: tType === input.trainType,
      };
    })
    .sort((a, b) => a.priceDh - b.priceDh);

  return {
    predictedPriceDh: Math.round(mean),
    exactPrediction: Number(mean.toFixed(2)),
    rangeMinDh: Math.round(sorted[lowIdx]),
    rangeMaxDh: Math.round(sorted[highIdx]),
    estimatedArrival: arrival.formatted,
    durationFormatted: formatDuration(input.dureeMins),
    trainComparison,
  };
}

export function findCorridor(
  corridors: readonly CorridorInfo[],
  depart: string,
  arrivee: string,
): CorridorInfo | undefined {
  return corridors.find((c) => c.depart === depart && c.arrivee === arrivee);
}

export function filterTrips(trips: readonly OncfTrip[], filters: TripFilters): OncfTrip[] {
  const query = filters.searchQuery.trim().toLowerCase();
  return trips.filter((trip) => {
    if (filters.gareDepart !== 'ALL' && trip.gareDepart !== filters.gareDepart) return false;
    if (filters.gareArrivee !== 'ALL' && trip.gareArrivee !== filters.gareArrivee) return false;
    if (filters.trainType !== 'ALL' && trip.trainType !== filters.trainType) return false;
    if (filters.nbArrets !== 'ALL' && trip.nbArrets !== filters.nbArrets) return false;
    if (filters.info !== 'ALL' && trip.info !== filters.info) return false;
    if (trip.prixDh > filters.maxPriceDh) return false;
    if (query.length > 0) {
      const haystack = `${trip.gareDepart} ${trip.gareArrivee} ${trip.trajet} ${trip.trainType} ${trip.info}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function computeFilteredStats(trips: readonly OncfTrip[]): FilteredAggregation {
  if (trips.length === 0) {
    return {
      count: 0,
      meanPriceDh: 0,
      minPriceDh: 0,
      maxPriceDh: 0,
      meanDurationMins: 0,
      byTrainType: [],
      byStops: [],
      byPeriod: [],
    };
  }

  let priceSum = 0;
  let durSum = 0;
  let minPrice = Infinity;
  let maxPrice = -Infinity;

  const trainMap = new Map<string, { sum: number; count: number }>();
  const stopsMap = new Map<string, { sum: number; count: number }>();
  const periodMap = new Map<string, { sum: number; count: number }>();

  for (const trip of trips) {
    priceSum += trip.prixDh;
    durSum += trip.dureeMins;
    if (trip.prixDh < minPrice) minPrice = trip.prixDh;
    if (trip.prixDh > maxPrice) maxPrice = trip.prixDh;

    const tEntry = trainMap.get(trip.trainType) ?? { sum: 0, count: 0 };
    tEntry.sum += trip.prixDh;
    tEntry.count += 1;
    trainMap.set(trip.trainType, tEntry);

    const sEntry = stopsMap.get(trip.nbArrets) ?? { sum: 0, count: 0 };
    sEntry.sum += trip.prixDh;
    sEntry.count += 1;
    stopsMap.set(trip.nbArrets, sEntry);

    const pEntry = periodMap.get(trip.tranche) ?? { sum: 0, count: 0 };
    pEntry.sum += trip.prixDh;
    pEntry.count += 1;
    periodMap.set(trip.tranche, pEntry);
  }

  const byTrainType = Array.from(trainMap.entries())
    .map(([label, val]) => ({
      label,
      meanPrice: Number((val.sum / val.count).toFixed(1)),
      count: val.count,
    }))
    .sort((a, b) => b.meanPrice - a.meanPrice);

  const byStops = STOPS_ORDER.filter((label) => stopsMap.has(label)).map((label) => {
    const val = stopsMap.get(label)!;
    return {
      label,
      meanPrice: Number((val.sum / val.count).toFixed(1)),
      count: val.count,
    };
  });

  const byPeriod = PERIOD_ORDER.filter((label) => periodMap.has(label)).map((label) => {
    const val = periodMap.get(label)!;
    return {
      label,
      count: val.count,
      meanPrice: Number((val.sum / val.count).toFixed(1)),
    };
  });

  return {
    count: trips.length,
    meanPriceDh: Number((priceSum / trips.length).toFixed(1)),
    minPriceDh: minPrice,
    maxPriceDh: maxPrice,
    meanDurationMins: Math.round(durSum / trips.length),
    byTrainType,
    byStops,
    byPeriod,
  };
}
