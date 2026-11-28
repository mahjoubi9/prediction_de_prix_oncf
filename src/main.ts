import './styles/main.css';
import { initFormValidation } from './components/ariaValidation';
import { DashboardCharts } from './components/charts';
import {
  computeFilteredStats,
  filterTrips,
  findCorridor,
  formatDuration,
  predictTicketPrice,
} from './ml/predictor';
import { loadOncfBundle } from './services/dataService';
import type {
  CorridorInfo,
  DashboardDataPayload,
  OncfModelPayload,
  OncfTrip,
  PredictionInput,
  TripFilters,
} from './types/oncf';

const PAGE_SIZE = 25;
type ComfortLevel = 'first' | 'second' | 'couchette';

const FEATURED_DESTINATIONS: readonly string[] = [
  'Tanger-Ville',
  'Marrakech',
  'Fès',
  'Oujda',
  'Nador',
  'Agadir (Supratours)',
];

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Élément DOM manquant: #${id}`);
  return el as T;
}

function populateSelect(
  select: HTMLSelectElement,
  items: readonly string[],
  includeAllOption = false,
  allLabel = 'Tous',
): void {
  select.replaceChildren();
  if (includeAllOption) {
    const opt = document.createElement('option');
    opt.value = 'ALL';
    opt.textContent = allLabel;
    select.append(opt);
  }
  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item;
    opt.textContent = item;
    select.append(opt);
  }
}

function toIsoDate(ddmmyyyy: string): string {
  const [d, m, y] = ddmmyyyy.split('/');
  if (!d || !m || !y) return '2025-05-15';
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

function detectComfortFromTrain(trainType: string): ComfortLevel {
  if (trainType.includes('Couchette')) return 'couchette';
  if (trainType.includes('1ère Classe')) return 'first';
  return 'second';
}

function resolveTrainForComfort(
  currentTrain: string,
  comfort: ComfortLevel,
  availableTrains: readonly string[],
): string {
  if (comfort === 'couchette') {
    return availableTrains.includes('Train de Nuit Couchette') ? 'Train de Nuit Couchette' : currentTrain;
  }

  const baseFamily = currentTrain.includes('Al Boraq')
    ? 'Al Boraq'
    : currentTrain.includes('Al Atlas')
      ? 'Al Atlas'
      : currentTrain.includes('TNR')
        ? 'TNR'
        : currentTrain.includes('Train de Nuit')
          ? 'Train de Nuit'
          : currentTrain;

  if (comfort === 'first') {
    const firstClass = `${baseFamily} 1ère Classe`;
    if (availableTrains.includes(firstClass)) return firstClass;
    return availableTrains.find((t) => t.includes('1ère Classe')) ?? currentTrain;
  }

  if (availableTrains.includes(baseFamily)) return baseFamily;
  return availableTrains.find((t) => !t.includes('1ère Classe') && !t.includes('Couchette')) ?? currentTrain;
}

function renderMetricsStrip(model: OncfModelPayload): void {
  const container = getEl<HTMLDivElement>('model-metrics-strip');
  const rf = model.metrics.random_forest;
  const dt = model.metrics.decision_tree;

  getEl<HTMLElement>('header-ml-badge').textContent = `ML • R² ${(rf.r2 * 100).toFixed(1)}%`;

  const chips = [
    `Random Forest R² : ${(rf.r2 * 100).toFixed(1)}%`,
    `MAE : ${rf.mae} DH`,
    `RMSE : ${rf.rmse} DH`,
    `MAPE : ${rf.mape}%`,
    `Decision Tree R² : ${(dt.r2 * 100).toFixed(1)}%`,
  ];

  container.replaceChildren(
    ...chips.map((text) => {
      const span = document.createElement('span');
      span.className = 'metric-chip';
      span.textContent = text;
      return span;
    }),
  );
}

function renderBestFaresAccordion(
  corridors: readonly CorridorInfo[],
  onSelectCorridor: (corridor: CorridorInfo) => void,
): void {
  const container = getEl<HTMLDivElement>('best-fares-accordion');
  const items: HTMLDetailsElement[] = [];

  FEATURED_DESTINATIONS.forEach((dest, idx) => {
    const matching = corridors
      .filter((c) => c.arrivee === dest)
      .sort((a, b) => a.min_price_dh - b.min_price_dh)
      .slice(0, 4);

    if (matching.length === 0) return;

    const details = document.createElement('details');
    if (idx === 0) details.open = true;

    const summary = document.createElement('summary');
    summary.textContent = dest;

    const ul = document.createElement('ul');
    ul.className = 'fare-routes-list';

    for (const corridor of matching) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fare-route-btn';

      const routeLabel = document.createElement('span');
      routeLabel.textContent = `› Depuis ${corridor.depart}`;

      const priceSpan = document.createElement('span');
      priceSpan.className = 'fare-price-tag';
      const prefix = document.createElement('small');
      prefix.textContent = 'à partir de';
      priceSpan.append(prefix, `${corridor.min_price_dh} Dh`);

      btn.append(routeLabel, priceSpan);
      btn.addEventListener('click', () => onSelectCorridor(corridor));
      li.append(btn);
      ul.append(li);
    }

    details.append(summary, ul);
    items.push(details);
  });

  container.replaceChildren(...items);
}

function setupApp(model: OncfModelPayload, dashboard: DashboardDataPayload): void {
  const predForm = getEl<HTMLFormElement>('predictor-form');
  const predDepart = getEl<HTMLSelectElement>('pred-depart');
  const predArrivee = getEl<HTMLSelectElement>('pred-arrivee');
  const predTrain = getEl<HTMLSelectElement>('pred-train');
  const predInfo = getEl<HTMLSelectElement>('pred-info');
  const predDate = getEl<HTMLInputElement>('pred-date');
  const predTime = getEl<HTMLInputElement>('pred-time');
  const predStops = getEl<HTMLSelectElement>('pred-stops');
  const predDuration = getEl<HTMLInputElement>('pred-duration');
  const swapBtn = getEl<HTMLButtonElement>('swap-stations-btn');
  const tarifToggle = getEl<HTMLInputElement>('tarif-toggle');
  const comfortButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.comfort-btn'));

  const stations = model.encoders.depart_stations;
  const arriveeStations = model.encoders.arrivee_stations;
  const trainTypes = Object.keys(model.encoders.train_type_map).sort();
  const stopOptions = Object.keys(model.encoders.stops_map);
  const infoOptions = Object.keys(model.encoders.info_map);

  populateSelect(predDepart, stations);
  populateSelect(predArrivee, arriveeStations);
  populateSelect(predTrain, trainTypes);
  populateSelect(predStops, stopOptions);
  populateSelect(predInfo, infoOptions);

  predDepart.value = stations.includes('Casa-Voyageurs') ? 'Casa-Voyageurs' : stations[0];
  predArrivee.value = arriveeStations.includes('Tanger-Ville') ? 'Tanger-Ville' : arriveeStations[1];
  predTrain.value = trainTypes.includes('Al Boraq') ? 'Al Boraq' : trainTypes[0];
  predInfo.value = infoOptions.includes('Aucune info') ? 'Aucune info' : infoOptions[0];
  predDate.value = '2025-06-14';
  predTime.value = '09:00';
  predStops.value = '2 arrêts';
  predDuration.value = '130';

  const syncComfortButtons = (): void => {
    const active = detectComfortFromTrain(predTrain.value);
    for (const btn of comfortButtons) {
      const isSelected = btn.dataset.comfort === active;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    }
  };

  const syncTarifToggle = (): void => {
    tarifToggle.checked = predInfo.value !== 'Aucune info';
  };

  const syncSameStationValidity = (): void => {
    if (predDepart.value === predArrivee.value) {
      predArrivee.setCustomValidity("La gare d'arrivée doit être différente de la gare de départ.");
    } else {
      predArrivee.setCustomValidity('');
    }
  };

  const applyCorridorDefaults = (): void => {
    const corridor = findCorridor(model.corridors, predDepart.value, predArrivee.value);
    if (corridor) {
      predDuration.value = String(corridor.typical_duration_mins);
      predStops.value = corridor.typical_stops;
      if (!corridor.train_types.includes(predTrain.value)) {
        predTrain.value = corridor.train_types[0];
      }
      syncComfortButtons();
    }
  };

  const renderPrediction = (): void => {
    syncSameStationValidity();
    syncComfortButtons();
    syncTarifToggle();
    if (!predForm.checkValidity()) {
      return;
    }

    const input: PredictionInput = {
      gareDepart: predDepart.value,
      gareArrivee: predArrivee.value,
      trainType: predTrain.value,
      dateVoyage: predDate.value,
      heureDepart: predTime.value,
      dureeMins: Number(predDuration.value),
      nbArrets: predStops.value,
      infoSupplementaire: predInfo.value,
    };

    const result = predictTicketPrice(model, input);
    const corridor = findCorridor(model.corridors, input.gareDepart, input.gareArrivee);

    getEl<HTMLElement>('res-price').textContent = String(result.predictedPriceDh);
    getEl<HTMLElement>('res-range').textContent =
      `Fourchette arbres (P10–P90) : ${result.rangeMinDh} – ${result.rangeMaxDh} DH`;
    getEl<HTMLElement>('res-train-pill').textContent = input.trainType;
    getEl<HTMLElement>('res-depart').textContent = input.gareDepart;
    getEl<HTMLElement>('res-arrivee').textContent = input.gareArrivee;
    getEl<HTMLElement>('res-dep-time').textContent = input.heureDepart;
    getEl<HTMLElement>('res-arr-time').textContent = result.estimatedArrival;
    getEl<HTMLElement>('res-duration-label').textContent = result.durationFormatted;
    getEl<HTMLElement>('res-stops-label').textContent = input.nbArrets;

    const noteEl = getEl<HTMLElement>('res-corridor-note');
    noteEl.textContent = corridor
      ? `Corridor ONCF (${corridor.typical_route}) • Tarif observé : ${corridor.min_price_dh}–${corridor.max_price_dh} DH (moy. ${corridor.avg_price_dh} DH)`
      : 'Corridor personnalisé estimé par généralisation du modèle Random Forest.';

    const comparisonList = getEl<HTMLUListElement>('res-comparison-list');
    comparisonList.replaceChildren(
      ...result.trainComparison.map((item) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'comparison-btn';
        if (item.isSelected) {
          btn.setAttribute('aria-current', 'true');
        }
        const nameSpan = document.createElement('span');
        nameSpan.textContent = item.trainType;
        const priceSpan = document.createElement('strong');
        priceSpan.textContent = `${item.priceDh} DH`;
        btn.append(nameSpan, priceSpan);
        btn.addEventListener('click', () => {
          predTrain.value = item.trainType;
          renderPrediction();
        });
        li.append(btn);
        return li;
      }),
    );
  };

  initFormValidation(predForm);

  for (const btn of comfortButtons) {
    btn.addEventListener('click', () => {
      const comfort = (btn.dataset.comfort as ComfortLevel | undefined) ?? 'second';
      predTrain.value = resolveTrainForComfort(predTrain.value, comfort, trainTypes);
      renderPrediction();
    });
  }

  tarifToggle.addEventListener('change', () => {
    if (tarifToggle.checked) {
      if (predInfo.value === 'Aucune info') {
        predInfo.value = infoOptions.includes('Tarif Yalla') ? 'Tarif Yalla' : infoOptions[0];
      }
    } else if (infoOptions.includes('Aucune info')) {
      predInfo.value = 'Aucune info';
    }
    renderPrediction();
  });

  predDepart.addEventListener('change', () => {
    syncSameStationValidity();
    applyCorridorDefaults();
    renderPrediction();
  });

  predArrivee.addEventListener('change', () => {
    syncSameStationValidity();
    applyCorridorDefaults();
    renderPrediction();
  });

  swapBtn.addEventListener('click', () => {
    const prevDep = predDepart.value;
    predDepart.value = predArrivee.value;
    predArrivee.value = prevDep;
    syncSameStationValidity();
    applyCorridorDefaults();
    renderPrediction();
  });

  [predTrain, predInfo, predDate, predTime, predStops, predDuration].forEach((ctrl) => {
    ctrl.addEventListener('change', renderPrediction);
  });

  predForm.addEventListener('submit', (e) => {
    e.preventDefault();
    syncSameStationValidity();
    if (!predForm.reportValidity()) {
      const firstInvalid = predForm.querySelector<HTMLElement>(':invalid');
      firstInvalid?.focus();
      return;
    }
    renderPrediction();
    document.querySelector('.ticket-showcase')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  renderBestFaresAccordion(model.corridors, (corridor) => {
    predDepart.value = corridor.depart;
    predArrivee.value = corridor.arrivee;
    predTrain.value = corridor.train_types[0] ?? predTrain.value;
    predDuration.value = String(corridor.typical_duration_mins);
    predStops.value = corridor.typical_stops;
    renderPrediction();
    getEl<HTMLElement>('predictor-section').scrollIntoView({ behavior: 'smooth' });
  });

  // --- DASHBOARD & FILTRES ---
  const fltDepart = getEl<HTMLSelectElement>('flt-depart');
  const fltArrivee = getEl<HTMLSelectElement>('flt-arrivee');
  const fltTrain = getEl<HTMLSelectElement>('flt-train');
  const fltStops = getEl<HTMLSelectElement>('flt-stops');
  const fltInfo = getEl<HTMLSelectElement>('flt-info');
  const fltMaxPrice = getEl<HTMLInputElement>('flt-max-price');
  const fltMaxPriceVal = getEl<HTMLElement>('flt-max-price-val');
  const fltSearch = getEl<HTMLInputElement>('flt-search');
  const resetFiltersBtn = getEl<HTMLButtonElement>('reset-filters-btn');
  const prevPageBtn = getEl<HTMLButtonElement>('prev-page-btn');
  const nextPageBtn = getEl<HTMLButtonElement>('next-page-btn');

  populateSelect(fltDepart, stations, true, 'Toutes les gares');
  populateSelect(fltArrivee, arriveeStations, true, 'Toutes les gares');
  populateSelect(fltTrain, trainTypes, true, 'Toutes les gammes');
  populateSelect(fltStops, stopOptions, true, 'Tous');
  populateSelect(fltInfo, infoOptions, true, 'Tous les tarifs');

  fltMaxPrice.max = String(dashboard.summary.max_price_dh);
  fltMaxPrice.min = String(dashboard.summary.min_price_dh);
  fltMaxPrice.value = String(dashboard.summary.max_price_dh);
  fltMaxPriceVal.textContent = `${dashboard.summary.max_price_dh} DH`;

  const charts = new DashboardCharts();
  charts.renderFeatureImportances(model.feature_importances);
  renderMetricsStrip(model);

  let currentPage = 1;
  let currentFilteredTrips: OncfTrip[] = [];

  const simulateTrip = (trip: OncfTrip): void => {
    predDepart.value = trip.gareDepart;
    predArrivee.value = trip.gareArrivee;
    predTrain.value = trip.trainType;
    predInfo.value = trip.info;
    predDate.value = toIsoDate(trip.dateVoyage);
    predTime.value = trip.heureDepart;
    predStops.value = trip.nbArrets;
    predDuration.value = String(trip.dureeMins);
    renderPrediction();
    getEl<HTMLElement>('predictor-section').scrollIntoView({ behavior: 'smooth' });
  };

  const renderTablePage = (): void => {
    const total = currentFilteredTrips.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    currentPage = Math.min(Math.max(1, currentPage), totalPages);

    const start = (currentPage - 1) * PAGE_SIZE;
    const slice = currentFilteredTrips.slice(start, start + PAGE_SIZE);

    const tbody = getEl<HTMLTableSectionElement>('trips-tbody');
    if (slice.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 9;
      td.textContent = 'Aucun trajet ne correspond aux filtres sélectionnés.';
      tr.append(td);
      tbody.replaceChildren(tr);
    } else {
      const rows = slice.map((trip) => {
        const tr = document.createElement('tr');

        const thTrain = document.createElement('th');
        thTrain.scope = 'row';
        thTrain.textContent = trip.trainType;

        const tdRoute = document.createElement('td');
        tdRoute.textContent = trip.trajet;

        const tdPair = document.createElement('td');
        tdPair.textContent = `${trip.gareDepart} → ${trip.gareArrivee}`;

        const tdDate = document.createElement('td');
        tdDate.textContent = trip.dateVoyage;

        const tdTimes = document.createElement('td');
        tdTimes.textContent = `${trip.heureDepart} – ${trip.heureArrivee}`;

        const tdDur = document.createElement('td');
        tdDur.textContent = trip.duree;

        const tdStops = document.createElement('td');
        tdStops.textContent = trip.nbArrets;

        const tdPrice = document.createElement('td');
        tdPrice.className = 'price-cell';
        tdPrice.textContent = `${trip.prixDh} DH`;

        const tdAction = document.createElement('td');
        const simBtn = document.createElement('button');
        simBtn.type = 'button';
        simBtn.className = 'btn-simulate';
        simBtn.textContent = 'Simuler';
        simBtn.addEventListener('click', () => simulateTrip(trip));
        tdAction.append(simBtn);

        tr.append(thTrain, tdRoute, tdPair, tdDate, tdTimes, tdDur, tdStops, tdPrice, tdAction);
        return tr;
      });
      tbody.replaceChildren(...rows);
    }

    getEl<HTMLElement>('table-count-info').textContent = `${total} trajets affichés`;
    getEl<HTMLElement>('page-indicator').textContent = `Page ${currentPage} / ${totalPages}`;
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = currentPage >= totalPages;
  };

  const applyDashboardFilters = (resetPage = true): void => {
    if (resetPage) currentPage = 1;

    const filters: TripFilters = {
      gareDepart: fltDepart.value,
      gareArrivee: fltArrivee.value,
      trainType: fltTrain.value,
      nbArrets: fltStops.value,
      info: fltInfo.value,
      maxPriceDh: Number(fltMaxPrice.value),
      searchQuery: fltSearch.value,
    };

    currentFilteredTrips = filterTrips(dashboard.trips, filters);
    const stats = computeFilteredStats(currentFilteredTrips);

    getEl<HTMLElement>('kpi-count').textContent = String(stats.count);
    getEl<HTMLElement>('kpi-total-sub').textContent =
      `sur ${dashboard.summary.sample_records} échantillonnés (${dashboard.summary.total_records.toLocaleString('fr-FR')} total)`;
    getEl<HTMLElement>('kpi-mean-price').textContent =
      stats.count > 0 ? `${stats.meanPriceDh} DH` : '-- DH';
    getEl<HTMLElement>('kpi-range-price').textContent =
      stats.count > 0 ? `${stats.minPriceDh} – ${stats.maxPriceDh} DH` : '--';
    getEl<HTMLElement>('kpi-mean-duration').textContent =
      stats.count > 0 ? formatDuration(stats.meanDurationMins) : '--';

    charts.renderDynamic(stats);
    renderTablePage();
  };

  [fltDepart, fltArrivee, fltTrain, fltStops, fltInfo].forEach((sel) => {
    sel.addEventListener('change', () => applyDashboardFilters(true));
  });

  fltMaxPrice.addEventListener('input', () => {
    fltMaxPriceVal.textContent = `${fltMaxPrice.value} DH`;
    applyDashboardFilters(true);
  });

  fltSearch.addEventListener('input', () => applyDashboardFilters(true));

  resetFiltersBtn.addEventListener('click', () => {
    fltDepart.value = 'ALL';
    fltArrivee.value = 'ALL';
    fltTrain.value = 'ALL';
    fltStops.value = 'ALL';
    fltInfo.value = 'ALL';
    fltMaxPrice.value = String(dashboard.summary.max_price_dh);
    fltMaxPriceVal.textContent = `${dashboard.summary.max_price_dh} DH`;
    fltSearch.value = '';
    applyDashboardFilters(true);
  });

  prevPageBtn.addEventListener('click', () => {
    currentPage -= 1;
    renderTablePage();
  });

  nextPageBtn.addEventListener('click', () => {
    currentPage += 1;
    renderTablePage();
  });

  renderPrediction();
  applyDashboardFilters(true);
}

async function bootstrap(): Promise<void> {
  const loadingBanner = getEl<HTMLElement>('loading-banner');
  const errorBanner = getEl<HTMLElement>('error-banner');

  try {
    const { model, dashboard } = await loadOncfBundle();
    loadingBanner.hidden = true;
    setupApp(model, dashboard);
  } catch (err) {
    loadingBanner.hidden = true;
    errorBanner.hidden = false;
    errorBanner.textContent =
      err instanceof Error
        ? `Erreur de chargement : ${err.message}`
        : 'Erreur inattendue lors du chargement des données ONCF.';
  }
}

void bootstrap();
