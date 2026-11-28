export interface SerializedTree {
  readonly cl: readonly number[];
  readonly cr: readonly number[];
  readonly f: readonly number[];
  readonly th: readonly number[];
  readonly v: readonly number[];
}

export interface ModelMetrics {
  readonly train_r2: number;
  readonly r2: number;
  readonly mae: number;
  readonly mse: number;
  readonly rmse: number;
  readonly mape: number;
}

export interface FeatureImportance {
  readonly feature: string;
  readonly importance: number;
}

export interface CorridorInfo {
  readonly depart: string;
  readonly arrivee: string;
  readonly train_types: readonly string[];
  readonly typical_duration_mins: number;
  readonly typical_stops: string;
  readonly typical_route: string;
  readonly avg_price_dh: number;
  readonly min_price_dh: number;
  readonly max_price_dh: number;
  readonly count: number;
}

export interface ModelEncoders {
  readonly depart_stations: readonly string[];
  readonly arrivee_stations: readonly string[];
  readonly train_type_map: Readonly<Record<string, number>>;
  readonly arrivee_map: Readonly<Record<string, number>>;
  readonly stops_map: Readonly<Record<string, number>>;
  readonly info_map: Readonly<Record<string, number>>;
}

export interface OncfModelPayload {
  readonly model_type: string;
  readonly currency: string;
  readonly n_estimators: number;
  readonly feature_names: readonly string[];
  readonly encoders: ModelEncoders;
  readonly metrics: {
    readonly random_forest: ModelMetrics;
    readonly decision_tree: ModelMetrics;
  };
  readonly feature_importances: readonly FeatureImportance[];
  readonly corridors: readonly CorridorInfo[];
  readonly trees: readonly SerializedTree[];
}

export interface OncfTrip {
  readonly id: number;
  readonly trainType: string;
  readonly dateVoyage: string;
  readonly gareDepart: string;
  readonly gareArrivee: string;
  readonly trajet: string;
  readonly heureDepart: string;
  readonly heureArrivee: string;
  readonly duree: string;
  readonly dureeMins: number;
  readonly nbArrets: string;
  readonly info: string;
  readonly prixDh: number;
  readonly tranche: string;
}

export interface TrainTypeStat {
  readonly train_type: string;
  readonly count: number;
  readonly mean_price: number;
  readonly median_price: number;
  readonly min_price: number;
  readonly max_price: number;
}

export interface StopsStat {
  readonly stops: string;
  readonly count: number;
  readonly mean_price: number;
  readonly mean_duration_mins: number;
}

export interface PeriodStat {
  readonly period: string;
  readonly count: number;
  readonly mean_price: number;
}

export interface MonthStat {
  readonly month: string;
  readonly count: number;
  readonly mean_price: number;
}

export interface DashboardSummary {
  readonly total_records: number;
  readonly sample_records: number;
  readonly mean_price_dh: number;
  readonly median_price_dh: number;
  readonly min_price_dh: number;
  readonly max_price_dh: number;
  readonly unique_depart_stations: number;
  readonly unique_arrivee_stations: number;
  readonly unique_train_types: number;
}

export interface DashboardDataPayload {
  readonly summary: DashboardSummary;
  readonly by_train_type: readonly TrainTypeStat[];
  readonly by_stops: readonly StopsStat[];
  readonly by_dep_period: readonly PeriodStat[];
  readonly by_month: readonly MonthStat[];
  readonly trips: readonly OncfTrip[];
}

export interface PredictionInput {
  readonly gareDepart: string;
  readonly gareArrivee: string;
  readonly trainType: string;
  readonly dateVoyage: string; // YYYY-MM-DD or DD/MM/YYYY
  readonly heureDepart: string; // HH:MM
  readonly dureeMins: number;
  readonly nbArrets: string;
  readonly infoSupplementaire: string;
}

export interface TrainComparisonItem {
  readonly trainType: string;
  readonly priceDh: number;
  readonly isSelected: boolean;
}

export interface PredictionResult {
  readonly predictedPriceDh: number;
  readonly exactPrediction: number;
  readonly rangeMinDh: number;
  readonly rangeMaxDh: number;
  readonly estimatedArrival: string;
  readonly durationFormatted: string;
  readonly trainComparison: readonly TrainComparisonItem[];
}

export interface TripFilters {
  readonly gareDepart: string;
  readonly gareArrivee: string;
  readonly trainType: string;
  readonly nbArrets: string;
  readonly info: string;
  readonly maxPriceDh: number;
  readonly searchQuery: string;
}

export interface FilteredAggregation {
  readonly count: number;
  readonly meanPriceDh: number;
  readonly minPriceDh: number;
  readonly maxPriceDh: number;
  readonly meanDurationMins: number;
  readonly byTrainType: readonly { label: string; meanPrice: number; count: number }[];
  readonly byStops: readonly { label: string; meanPrice: number; count: number }[];
  readonly byPeriod: readonly { label: string; count: number; meanPrice: number }[];
}
