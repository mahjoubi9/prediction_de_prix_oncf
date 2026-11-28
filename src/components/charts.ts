import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import type { FeatureImportance, FilteredAggregation } from '../types/oncf';

Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
);

const FEATURE_LABELS: Readonly<Record<string, string>> = {
  Train_Type: 'Type de train ONCF',
  Gare_Arrivee: "Gare d'arrivée",
  Info_Supplementaire: 'Tarif / Réduction',
  Duree_heures: 'Durée (heures)',
  Duree_mins: 'Durée (minutes)',
  Nb_Arrets: "Nombre d'arrêts",
  Jour_Semaine: 'Jour de semaine',
  Mois_Voyage: 'Mois de voyage',
  Jour_Voyage: 'Jour du mois',
  Heure_Depart_h: 'Heure de départ',
  Heure_Arrivee_h: "Heure d'arrivée",
};

function formatFeatureLabel(raw: string): string {
  if (raw.startsWith('Depart_')) {
    return `Départ : ${raw.slice('Depart_'.length)}`;
  }
  return FEATURE_LABELS[raw] ?? raw;
}

export class DashboardCharts {
  private trainChart?: Chart;
  private stopsChart?: Chart;
  private periodsChart?: Chart;
  private importanceChart?: Chart;

  public renderDynamic(stats: FilteredAggregation): void {
    this.renderTrainTypeChart(stats);
    this.renderStopsChart(stats);
    this.renderPeriodsChart(stats);
  }

  public renderFeatureImportances(importances: readonly FeatureImportance[]): void {
    const canvas = document.getElementById('chart-importance') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.importanceChart?.destroy();

    const topItems = importances.slice(0, 8);
    this.importanceChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: topItems.map((i) => formatFeatureLabel(i.feature)),
        datasets: [
          {
            label: 'Importance (%)',
            data: topItems.map((i) => i.importance),
            backgroundColor: '#4338ca',
            borderRadius: 8,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.parsed.x}% d'importance`,
            },
          },
        },
        scales: {
          x: { beginAtZero: true, ticks: { callback: (v) => `${v}%` } },
        },
      },
    });
  }

  private renderTrainTypeChart(stats: FilteredAggregation): void {
    const canvas = document.getElementById('chart-train-type') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.trainChart?.destroy();

    this.trainChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: stats.byTrainType.map((item) => item.label),
        datasets: [
          {
            label: 'Prix moyen (DH)',
            data: stats.byTrainType.map((item) => item.meanPrice),
            backgroundColor: '#60009c',
            borderRadius: 8,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const row = stats.byTrainType[ctx.dataIndex];
                return `${ctx.parsed.x} DH (${row?.count ?? 0} trajets)`;
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, ticks: { callback: (v) => `${v} DH` } },
        },
      },
    });
  }

  private renderStopsChart(stats: FilteredAggregation): void {
    const canvas = document.getElementById('chart-stops') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.stopsChart?.destroy();

    this.stopsChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: stats.byStops.map((item) => item.label),
        datasets: [
          {
            label: 'Prix moyen (DH)',
            data: stats.byStops.map((item) => item.meanPrice),
            backgroundColor: '#059669',
            borderRadius: 8,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const row = stats.byStops[ctx.dataIndex];
                return `${ctx.parsed.y} DH (${row?.count ?? 0} trajets)`;
              },
            },
          },
        },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => `${v} DH` } },
        },
      },
    });
  }

  private renderPeriodsChart(stats: FilteredAggregation): void {
    const canvas = document.getElementById('chart-periods') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.periodsChart?.destroy();

    this.periodsChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: stats.byPeriod.map((item) => item.label.replace(/\s*\(.*\)/, '')),
        datasets: [
          {
            label: 'Nombre de trajets',
            data: stats.byPeriod.map((item) => item.count),
            backgroundColor: '#7c3aed',
            borderRadius: 8,
            yAxisID: 'yCount',
          },
          {
            type: 'line',
            label: 'Prix moyen (DH)',
            data: stats.byPeriod.map((item) => item.meanPrice),
            borderColor: '#ff0025',
            backgroundColor: '#ff0025',
            tension: 0.25,
            yAxisID: 'yPrice',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          yCount: {
            type: 'linear',
            position: 'left',
            beginAtZero: true,
          },
          yPrice: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            grid: { drawOnChartArea: false },
            ticks: { callback: (v) => `${v} DH` },
          },
        },
      },
    });
  }
}
