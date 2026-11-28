import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeArrivalTime,
  computeFilteredStats,
  filterTrips,
  formatDuration,
  predictTicketPrice,
} from '../src/ml/predictor';
import type { DashboardDataPayload, OncfModelPayload, TripFilters } from '../src/types/oncf';

const modelPath = resolve(process.cwd(), 'public/data/model.json');
const dashboardPath = resolve(process.cwd(), 'public/data/dashboard_data.json');

const model = JSON.parse(readFileSync(modelPath, 'utf-8')) as OncfModelPayload;
const dashboard = JSON.parse(readFileSync(dashboardPath, 'utf-8')) as DashboardDataPayload;

describe('ONCF Random Forest predictor (TypeScript)', () => {
  it('formats durations cleanly', () => {
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(130)).toBe('2h 10m');
  });

  it('computes overnight arrival times with day offset', () => {
    const res = computeArrivalTime('22:30', 570);
    expect(res.arrHour).toBe(8);
    expect(res.arrMin).toBe(0);
    expect(res.formatted).toBe('08:00 (+1j)');
  });

  it('predicts realistic ONCF prices in DH and orders 1ère Classe above 2ème Classe', () => {
    const eco = predictTicketPrice(model, {
      gareDepart: 'Casa-Voyageurs',
      gareArrivee: 'Tanger-Ville',
      trainType: 'Al Boraq',
      dateVoyage: '2025-06-14',
      heureDepart: '09:00',
      dureeMins: 130,
      nbArrets: '2 arrêts',
      infoSupplementaire: 'Aucune info',
    });

    const first = predictTicketPrice(model, {
      gareDepart: 'Casa-Voyageurs',
      gareArrivee: 'Tanger-Ville',
      trainType: 'Al Boraq 1ère Classe',
      dateVoyage: '2025-06-14',
      heureDepart: '09:00',
      dureeMins: 130,
      nbArrets: '2 arrêts',
      infoSupplementaire: 'Aucune info',
    });

    expect(eco.predictedPriceDh).toBeGreaterThan(150);
    expect(eco.predictedPriceDh).toBeLessThan(400);
    expect(first.predictedPriceDh).toBeGreaterThan(eco.predictedPriceDh);
    expect(eco.rangeMinDh).toBeLessThanOrEqual(eco.predictedPriceDh);
    expect(eco.rangeMaxDh).toBeGreaterThanOrEqual(eco.predictedPriceDh);
    expect(eco.trainComparison.length).toBeGreaterThanOrEqual(2);
  });

  it('applies Tarif Yalla / Carte Jeune discount compared to Tarif Flex', () => {
    const yalla = predictTicketPrice(model, {
      gareDepart: 'Casa-Voyageurs',
      gareArrivee: 'Marrakech',
      trainType: 'Al Atlas',
      dateVoyage: '2025-05-12',
      heureDepart: '11:30',
      dureeMins: 170,
      nbArrets: '2 arrêts',
      infoSupplementaire: 'Tarif Yalla',
    });

    const flex = predictTicketPrice(model, {
      gareDepart: 'Casa-Voyageurs',
      gareArrivee: 'Marrakech',
      trainType: 'Al Atlas',
      dateVoyage: '2025-05-12',
      heureDepart: '11:30',
      dureeMins: 170,
      nbArrets: '2 arrêts',
      infoSupplementaire: 'Tarif Flex',
    });

    expect(yalla.predictedPriceDh).toBeLessThan(flex.predictedPriceDh);
  });

  it('filters dashboard trips and aggregates stats accurately', () => {
    const filters: TripFilters = {
      gareDepart: 'Casa-Voyageurs',
      gareArrivee: 'Tanger-Ville',
      trainType: 'Al Boraq',
      nbArrets: 'ALL',
      info: 'ALL',
      maxPriceDh: 520,
      searchQuery: 'TNG',
    };

    const filtered = filterTrips(dashboard.trips, filters);
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((t) => t.gareDepart === 'Casa-Voyageurs' && t.gareArrivee === 'Tanger-Ville')).toBe(true);

    const stats = computeFilteredStats(filtered);
    expect(stats.count).toBe(filtered.length);
    expect(stats.minPriceDh).toBeLessThanOrEqual(stats.meanPriceDh);
    expect(stats.meanPriceDh).toBeLessThanOrEqual(stats.maxPriceDh);

    const emptyStats = computeFilteredStats([]);
    expect(emptyStats.count).toBe(0);
    expect(emptyStats.meanPriceDh).toBe(0);
  });
});
