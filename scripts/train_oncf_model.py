"""Pipeline ML ONCF : nettoyage, feature engineering, entraînement RandomForest & export statique JSON."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn import metrics
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeRegressor

STOPS_MAP: dict[str, int] = {
    "direct": 0,
    "1 arrêt": 1,
    "2 arrêts": 2,
    "3 arrêts": 3,
    "4 arrêts": 4,
}


def parse_duration_to_hm(duration_str: str) -> tuple[int, int]:
    """Convertit une durée ('2h 10m', '50m', '5h') en (heures, minutes)."""
    text = str(duration_str).strip()
    if "h" not in text:
        text = f"0h {text}"
    elif "m" not in text:
        text = f"{text} 0m"
    parts = text.split()
    hours = int(parts[0][:-1])
    mins = int(parts[1][:-1])
    return hours, mins


def departure_period(hour: int) -> str:
    if 4 < hour <= 8:
        return "Tôt le matin (05h-08h)"
    if 8 < hour <= 12:
        return "Matin (09h-12h)"
    if 12 < hour <= 16:
        return "Après-midi (13h-16h)"
    if 16 < hour <= 20:
        return "Soirée (17h-20h)"
    return "Nuit (21h-04h)"


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray, train_r2: float) -> dict[str, float]:
    mae = float(metrics.mean_absolute_error(y_true, y_pred))
    mse = float(metrics.mean_squared_error(y_true, y_pred))
    rmse = float(np.sqrt(mse))
    r2 = float(metrics.r2_score(y_true, y_pred))
    mape = float(np.mean(np.abs((y_true - y_pred) / np.maximum(y_true, 1.0))) * 100.0)
    return {
        "train_r2": round(train_r2, 4),
        "r2": round(r2, 4),
        "mae": round(mae, 2),
        "mse": round(mse, 2),
        "rmse": round(rmse, 2),
        "mape": round(mape, 2),
    }


def serialize_tree(tree_estimator: DecisionTreeRegressor) -> dict[str, list[Any]]:
    """Sérialise un arbre sklearn en tableaux compacts pour exécution directe en TypeScript."""
    t = tree_estimator.tree_
    return {
        "cl": [int(x) for x in t.children_left.tolist()],
        "cr": [int(x) for x in t.children_right.tolist()],
        "f": [int(x) for x in t.feature.tolist()],
        "th": [round(float(x), 4) for x in t.threshold.tolist()],
        "v": [round(float(x[0][0]), 2) for x in t.value.tolist()],
    }


def build_feature_dataframe(
    df: pd.DataFrame,
    depart_stations: list[str],
    train_type_map: dict[str, int],
    arrivee_map: dict[str, int],
    info_map: dict[str, int],
) -> pd.DataFrame:
    """Transforme le DataFrame brut ONCF en matrice de features numérique déterministe."""
    work = df.copy()

    journey_dt = pd.to_datetime(work["Date_Voyage"], format="%d/%m/%Y")
    dep_dt = pd.to_datetime(work["Heure_Depart"], format="%H:%M")
    # Heure_Arrivee peut contenir '%H:%M' ou '%H:%M %d %b'
    arr_hm = work["Heure_Arrivee"].astype(str).str.slice(0, 5)
    arr_dt = pd.to_datetime(arr_hm, format="%H:%M")

    hm_tuples = work["Duree"].apply(parse_duration_to_hm)

    features: dict[str, Any] = {
        "Train_Type": work["Train_Type"].map(train_type_map).fillna(0).astype(int),
        "Gare_Arrivee": work["Gare_Arrivee"].map(arrivee_map).fillna(0).astype(int),
        "Nb_Arrets": work["Nb_Arrets"].map(STOPS_MAP).fillna(0).astype(int),
        "Info_Supplementaire": work["Info_Supplementaire"].map(info_map).fillna(0).astype(int),
        "Jour_Voyage": journey_dt.dt.day.astype(int),
        "Mois_Voyage": journey_dt.dt.month.astype(int),
        "Jour_Semaine": journey_dt.dt.day_of_week.astype(int),
        "Heure_Depart_h": dep_dt.dt.hour.astype(int),
        "Heure_Depart_m": dep_dt.dt.minute.astype(int),
        "Heure_Arrivee_h": arr_dt.dt.hour.astype(int),
        "Heure_Arrivee_m": arr_dt.dt.minute.astype(int),
        "Duree_heures": [t[0] for t in hm_tuples],
        "Duree_mins": [t[1] for t in hm_tuples],
    }

    for station in depart_stations:
        features[f"Depart_{station}"] = (work["Gare_Depart"] == station).astype(int)

    return pd.DataFrame(features)


def build_corridors_catalog(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Construit un catalogue des corridors ONCF avec valeurs typiques pour auto-complétion UI."""
    work = df.copy()
    work["Duree_total_mins"] = work["Duree"].apply(lambda s: parse_duration_to_hm(s)[0] * 60 + parse_duration_to_hm(s)[1])
    catalog: list[dict[str, Any]] = []
    grouped = work.groupby(["Gare_Depart", "Gare_Arrivee"], sort=True)
    for (dep, arr), grp in grouped:
        train_types = sorted(grp["Train_Type"].unique().tolist())
        stops_mode = grp["Nb_Arrets"].mode().iloc[0]
        route_mode = grp["Trajet"].mode().iloc[0]
        catalog.append(
            {
                "depart": dep,
                "arrivee": arr,
                "train_types": train_types,
                "typical_duration_mins": int(round(grp["Duree_total_mins"].median())),
                "typical_stops": stops_mode,
                "typical_route": route_mode,
                "avg_price_dh": round(float(grp["Prix_DH"].mean()), 1),
                "min_price_dh": int(grp["Prix_DH"].min()),
                "max_price_dh": int(grp["Prix_DH"].max()),
                "count": int(len(grp)),
            }
        )
    return catalog


def build_dashboard_data(df: pd.DataFrame, sample_size: int = 2000) -> dict[str, Any]:
    """Prépare les agrégats EDA et un échantillon stratifié pour le dashboard statique."""
    work = df.copy()
    work["Duree_total_mins"] = work["Duree"].apply(lambda s: parse_duration_to_hm(s)[0] * 60 + parse_duration_to_hm(s)[1])
    work["Heure_Depart_h"] = pd.to_datetime(work["Heure_Depart"], format="%H:%M").dt.hour
    work["Tranche_Horaire"] = work["Heure_Depart_h"].apply(departure_period)
    work["Mois_Voyage"] = pd.to_datetime(work["Date_Voyage"], format="%d/%m/%Y").dt.month

    by_train_type = []
    for train_type, grp in work.groupby("Train_Type"):
        by_train_type.append(
            {
                "train_type": train_type,
                "count": int(len(grp)),
                "mean_price": round(float(grp["Prix_DH"].mean()), 1),
                "median_price": round(float(grp["Prix_DH"].median()), 1),
                "min_price": int(grp["Prix_DH"].min()),
                "max_price": int(grp["Prix_DH"].max()),
            }
        )
    by_train_type.sort(key=lambda x: x["mean_price"], reverse=True)

    by_stops = []
    for stops_label in ["direct", "1 arrêt", "2 arrêts", "3 arrêts", "4 arrêts"]:
        grp = work[work["Nb_Arrets"] == stops_label]
        if len(grp) > 0:
            by_stops.append(
                {
                    "stops": stops_label,
                    "count": int(len(grp)),
                    "mean_price": round(float(grp["Prix_DH"].mean()), 1),
                    "mean_duration_mins": round(float(grp["Duree_total_mins"].mean()), 1),
                }
            )

    period_order = [
        "Tôt le matin (05h-08h)",
        "Matin (09h-12h)",
        "Après-midi (13h-16h)",
        "Soirée (17h-20h)",
        "Nuit (21h-04h)",
    ]
    by_dep_period = []
    for period in period_order:
        grp = work[work["Tranche_Horaire"] == period]
        if len(grp) > 0:
            by_dep_period.append(
                {
                    "period": period,
                    "count": int(len(grp)),
                    "mean_price": round(float(grp["Prix_DH"].mean()), 1),
                }
            )

    month_names = {3: "Mars", 4: "Avril", 5: "Mai", 6: "Juin", 7: "Juillet"}
    by_month = []
    for month_num in sorted(work["Mois_Voyage"].unique().tolist()):
        grp = work[work["Mois_Voyage"] == month_num]
        by_month.append(
            {
                "month": month_names.get(int(month_num), str(month_num)),
                "count": int(len(grp)),
                "mean_price": round(float(grp["Prix_DH"].mean()), 1),
            }
        )

    sample_df = work.sample(n=min(sample_size, len(work)), random_state=42).reset_index(drop=True)
    trips = [
        {
            "id": idx + 1,
            "trainType": str(row["Train_Type"]),
            "dateVoyage": str(row["Date_Voyage"]),
            "gareDepart": str(row["Gare_Depart"]),
            "gareArrivee": str(row["Gare_Arrivee"]),
            "trajet": str(row["Trajet"]),
            "heureDepart": str(row["Heure_Depart"]),
            "heureArrivee": str(row["Heure_Arrivee"]),
            "duree": str(row["Duree"]),
            "dureeMins": int(row["Duree_total_mins"]),
            "nbArrets": str(row["Nb_Arrets"]),
            "info": str(row["Info_Supplementaire"]),
            "prixDh": int(row["Prix_DH"]),
            "tranche": str(row["Tranche_Horaire"]),
        }
        for idx, row in sample_df.iterrows()
    ]

    return {
        "summary": {
            "total_records": int(len(work)),
            "sample_records": len(trips),
            "mean_price_dh": round(float(work["Prix_DH"].mean()), 1),
            "median_price_dh": round(float(work["Prix_DH"].median()), 1),
            "min_price_dh": int(work["Prix_DH"].min()),
            "max_price_dh": int(work["Prix_DH"].max()),
            "unique_depart_stations": int(work["Gare_Depart"].nunique()),
            "unique_arrivee_stations": int(work["Gare_Arrivee"].nunique()),
            "unique_train_types": int(work["Train_Type"].nunique()),
        },
        "by_train_type": by_train_type,
        "by_stops": by_stops,
        "by_dep_period": by_dep_period,
        "by_month": by_month,
        "trips": trips,
    }


def train_and_export(root: Path) -> dict[str, Any]:
    train_path = root / "data" / "Data_Train.xlsx"
    df = pd.read_excel(train_path, engine="openpyxl").dropna()

    # Target-guided ordinal encodings & One-Hot station list
    depart_stations = sorted(df["Gare_Depart"].unique().tolist())
    arrivee_stations = sorted(df["Gare_Arrivee"].unique().tolist())

    train_order = df.groupby("Train_Type")["Prix_DH"].mean().sort_values().index.tolist()
    train_type_map = {name: idx for idx, name in enumerate(train_order)}

    arrivee_order = df.groupby("Gare_Arrivee")["Prix_DH"].mean().sort_values().index.tolist()
    arrivee_map = {name: idx for idx, name in enumerate(arrivee_order)}

    info_order = df.groupby("Info_Supplementaire")["Prix_DH"].mean().sort_values().index.tolist()
    info_map = {name: idx for idx, name in enumerate(info_order)}

    X = build_feature_dataframe(df, depart_stations, train_type_map, arrivee_map, info_map)
    y = df["Prix_DH"].to_numpy(dtype=float)

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=42)

    dt_model = DecisionTreeRegressor(max_depth=12, min_samples_leaf=3, random_state=42)
    dt_model.fit(X_train, y_train)
    dt_pred = dt_model.predict(X_test)
    dt_metrics = compute_metrics(y_test, dt_pred, float(dt_model.score(X_train, y_train)))

    rf_model = RandomForestRegressor(
        n_estimators=50,
        max_depth=12,
        min_samples_leaf=3,
        random_state=42,
        n_jobs=-1,
    )
    rf_model.fit(X_train, y_train)
    rf_pred = rf_model.predict(X_test)
    rf_metrics = compute_metrics(y_test, rf_pred, float(rf_model.score(X_train, y_train)))

    feature_names = X.columns.tolist()
    importances = [
        {"feature": name, "importance": round(float(imp) * 100.0, 2)}
        for name, imp in sorted(
            zip(feature_names, rf_model.feature_importances_),
            key=lambda pair: pair[1],
            reverse=True,
        )
    ]

    model_payload = {
        "model_type": "RandomForestRegressor",
        "currency": "DH",
        "n_estimators": len(rf_model.estimators_),
        "feature_names": feature_names,
        "encoders": {
            "depart_stations": depart_stations,
            "arrivee_stations": arrivee_stations,
            "train_type_map": train_type_map,
            "arrivee_map": arrivee_map,
            "stops_map": STOPS_MAP,
            "info_map": info_map,
        },
        "metrics": {
            "random_forest": rf_metrics,
            "decision_tree": dt_metrics,
        },
        "feature_importances": importances[:10],
        "corridors": build_corridors_catalog(df),
        "trees": [serialize_tree(est) for est in rf_model.estimators_],
    }

    public_data_dir = root / "public" / "data"
    public_data_dir.mkdir(parents=True, exist_ok=True)

    model_out = public_data_dir / "model.json"
    dashboard_out = public_data_dir / "dashboard_data.json"

    model_out.write_text(json.dumps(model_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    dashboard_payload = build_dashboard_data(df)
    dashboard_out.write_text(json.dumps(dashboard_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Générer aussi les prédictions sur Test_set.xlsx
    test_path = root / "data" / "Test_set.xlsx"
    if test_path.exists():
        test_df = pd.read_excel(test_path, engine="openpyxl").dropna()
        X_val = build_feature_dataframe(test_df, depart_stations, train_type_map, arrivee_map, info_map)
        test_preds = rf_model.predict(X_val)
        print(f"Test_set.xlsx predictions -> count={len(test_preds)}, mean={test_preds.mean():.1f} DH")

    print(f"RandomForest metrics: {rf_metrics}")
    print(f"DecisionTree metrics: {dt_metrics}")
    print(f"Exported {model_out} ({model_out.stat().st_size / 1024:.1f} KB)")
    print(f"Exported {dashboard_out} ({dashboard_out.stat().st_size / 1024:.1f} KB)")
    return model_payload


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    train_and_export(root)


if __name__ == "__main__":
    main()
