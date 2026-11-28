"""Générateur de données synthétiques réalistes ONCF (Maroc) pour Data_Train.xlsx et Test_set.xlsx."""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Final

import pandas as pd

SEED: Final[int] = 42
N_TRAIN_ROWS: Final[int] = 10_683
N_TEST_ROWS: Final[int] = 2_671

STATIONS: Final[dict[str, str]] = {
    "Casa-Voyageurs": "CASA-VOY",
    "Casa-Port": "CASA-PRT",
    "Rabat-Agdal": "RBA-AGD",
    "Rabat-Ville": "RBA-VIL",
    "Kénitra": "KEN",
    "Tanger-Ville": "TNG",
    "Fès": "FES",
    "Meknès": "MEK",
    "Marrakech": "RAK",
    "Settat": "SET",
    "El Jadida": "ELJ",
    "Oujda": "OJD",
    "Taza": "TAZ",
    "Nador": "NAD",
    "Agadir (Supratours)": "AGA",
}


@dataclass(frozen=True)
class Corridor:
    depart: str
    arrivee: str
    distance_km: int
    base_minutes: int
    intermediates: tuple[str, ...]
    allowed_trains: tuple[str, ...]
    weight: int


CORRIDORS: Final[tuple[Corridor, ...]] = (
    # Axe LGV Al Boraq & TNR Atlantique
    Corridor("Casa-Voyageurs", "Tanger-Ville", 340, 130, ("Rabat-Agdal", "Kénitra"), ("Al Boraq", "Al Boraq 1ère Classe"), 16),
    Corridor("Tanger-Ville", "Casa-Voyageurs", 340, 130, ("Kénitra", "Rabat-Agdal"), ("Al Boraq", "Al Boraq 1ère Classe"), 16),
    Corridor("Rabat-Agdal", "Tanger-Ville", 250, 80, ("Kénitra",), ("Al Boraq", "Al Boraq 1ère Classe"), 11),
    Corridor("Tanger-Ville", "Rabat-Agdal", 250, 80, ("Kénitra",), ("Al Boraq", "Al Boraq 1ère Classe"), 11),
    Corridor("Kénitra", "Tanger-Ville", 200, 52, (), ("Al Boraq", "Al Boraq 1ère Classe"), 7),
    Corridor("Tanger-Ville", "Kénitra", 200, 52, (), ("Al Boraq", "Al Boraq 1ère Classe"), 7),
    Corridor("Casa-Voyageurs", "Rabat-Agdal", 90, 48, ("Mohammédia",), ("TNR", "TNR 1ère Classe", "Al Boraq", "Al Boraq 1ère Classe", "Al Atlas", "Al Atlas 1ère Classe"), 18),
    Corridor("Rabat-Agdal", "Casa-Voyageurs", 90, 48, ("Mohammédia",), ("TNR", "TNR 1ère Classe", "Al Boraq", "Al Boraq 1ère Classe", "Al Atlas", "Al Atlas 1ère Classe"), 18),
    Corridor("Casa-Port", "Rabat-Ville", 92, 55, ("Mohammédia", "Skhirat", "Rabat-Agdal"), ("TNR", "TNR 1ère Classe"), 15),
    Corridor("Rabat-Ville", "Casa-Port", 92, 55, ("Rabat-Agdal", "Skhirat", "Mohammédia"), ("TNR", "TNR 1ère Classe"), 15),
    Corridor("Casa-Port", "Kénitra", 138, 88, ("Mohammédia", "Rabat-Agdal", "Rabat-Ville", "Salé"), ("TNR", "TNR 1ère Classe"), 10),
    Corridor("Kénitra", "Casa-Port", 138, 88, ("Salé", "Rabat-Ville", "Rabat-Agdal", "Mohammédia"), ("TNR", "TNR 1ère Classe"), 10),
    Corridor("Casa-Voyageurs", "Settat", 72, 48, ("Berrechid",), ("TNR", "TNR 1ère Classe", "Al Atlas"), 7),
    Corridor("Settat", "Casa-Voyageurs", 72, 48, ("Berrechid",), ("TNR", "TNR 1ère Classe", "Al Atlas"), 7),
    Corridor("Casa-Voyageurs", "El Jadida", 106, 82, ("Azemmour",), ("TNR", "TNR 1ère Classe"), 6),
    Corridor("El Jadida", "Casa-Voyageurs", 106, 82, ("Azemmour",), ("TNR", "TNR 1ère Classe"), 6),
    # Axe Al Atlas Centre & Sud
    Corridor("Casa-Voyageurs", "Marrakech", 242, 162, ("Berrechid", "Settat", "Benguerir"), ("Al Atlas", "Al Atlas 1ère Classe"), 16),
    Corridor("Marrakech", "Casa-Voyageurs", 242, 162, ("Benguerir", "Settat", "Berrechid"), ("Al Atlas", "Al Atlas 1ère Classe"), 16),
    Corridor("Rabat-Agdal", "Marrakech", 330, 215, ("Casa-Voyageurs", "Settat", "Benguerir"), ("Al Atlas", "Al Atlas 1ère Classe"), 11),
    Corridor("Marrakech", "Rabat-Agdal", 330, 215, ("Benguerir", "Settat", "Casa-Voyageurs"), ("Al Atlas", "Al Atlas 1ère Classe"), 11),
    Corridor("Casa-Voyageurs", "Fès", 298, 215, ("Rabat-Agdal", "Kénitra", "Meknès"), ("Al Atlas", "Al Atlas 1ère Classe"), 13),
    Corridor("Fès", "Casa-Voyageurs", 298, 215, ("Meknès", "Kénitra", "Rabat-Agdal"), ("Al Atlas", "Al Atlas 1ère Classe"), 13),
    Corridor("Rabat-Agdal", "Fès", 210, 160, ("Kénitra", "Sidi Kacem", "Meknès"), ("Al Atlas", "Al Atlas 1ère Classe"), 10),
    Corridor("Fès", "Rabat-Agdal", 210, 160, ("Meknès", "Sidi Kacem", "Kénitra"), ("Al Atlas", "Al Atlas 1ère Classe"), 10),
    Corridor("Meknès", "Fès", 60, 44, (), ("Al Atlas", "Al Atlas 1ère Classe", "TNR"), 6),
    Corridor("Fès", "Meknès", 60, 44, (), ("Al Atlas", "Al Atlas 1ère Classe", "TNR"), 6),
    # Axe Oriental & Longue Distance
    Corridor("Fès", "Oujda", 352, 325, ("Taza", "Guercif", "Taourirt"), ("Al Atlas", "Al Atlas 1ère Classe", "Train de Nuit", "Train de Nuit Couchette"), 7),
    Corridor("Oujda", "Fès", 352, 325, ("Taourirt", "Guercif", "Taza"), ("Al Atlas", "Al Atlas 1ère Classe", "Train de Nuit", "Train de Nuit Couchette"), 7),
    Corridor("Fès", "Nador", 330, 295, ("Taza", "Taourirt"), ("Al Atlas", "Al Atlas 1ère Classe"), 5),
    Corridor("Nador", "Fès", 330, 295, ("Taourirt", "Taza"), ("Al Atlas", "Al Atlas 1ère Classe"), 5),
    Corridor("Casa-Voyageurs", "Oujda", 640, 560, ("Rabat-Ville", "Kénitra", "Fès", "Taza"), ("Train de Nuit", "Train de Nuit Couchette", "Al Atlas", "Al Atlas 1ère Classe"), 6),
    Corridor("Oujda", "Casa-Voyageurs", 640, 560, ("Taza", "Fès", "Kénitra", "Rabat-Ville"), ("Train de Nuit", "Train de Nuit Couchette", "Al Atlas", "Al Atlas 1ère Classe"), 6),
    Corridor("Tanger-Ville", "Marrakech", 580, 345, ("Kénitra", "Casa-Voyageurs", "Settat"), ("Al Boraq", "Al Boraq 1ère Classe", "Train de Nuit", "Train de Nuit Couchette"), 7),
    Corridor("Marrakech", "Tanger-Ville", 580, 345, ("Settat", "Casa-Voyageurs", "Kénitra"), ("Al Boraq", "Al Boraq 1ère Classe", "Train de Nuit", "Train de Nuit Couchette"), 7),
    # Combinaisons Supratours + Train
    Corridor("Casa-Voyageurs", "Agadir (Supratours)", 490, 385, ("Settat", "Marrakech"), ("Supratours + Train",), 6),
    Corridor("Agadir (Supratours)", "Casa-Voyageurs", 490, 385, ("Marrakech", "Settat"), ("Supratours + Train",), 6),
    Corridor("Marrakech", "Agadir (Supratours)", 250, 210, ("Chichaoua",), ("Supratours + Train",), 5),
    Corridor("Rabat-Agdal", "Agadir (Supratours)", 580, 430, ("Casa-Voyageurs", "Marrakech"), ("Supratours + Train",), 4),
)

TRAIN_RATE_PER_KM: Final[dict[str, float]] = {
    "TNR": 0.43,
    "TNR 1ère Classe": 0.65,
    "Al Atlas": 0.49,
    "Al Atlas 1ère Classe": 0.76,
    "Al Boraq": 0.72,
    "Al Boraq 1ère Classe": 1.12,
    "Train de Nuit": 0.46,
    "Train de Nuit Couchette": 0.78,
    "Supratours + Train": 0.56,
}

ADDITIONAL_INFOS: Final[tuple[tuple[str, float, float], ...]] = (
    ("Aucune info", 1.00, 0.58),
    ("Tarif Flex", 1.12, 0.14),
    ("Tarif Yalla", 0.76, 0.11),
    ("Carte Jeune (-30%)", 0.74, 0.09),
    ("Bagage inclus", 1.03, 0.08),
)


def _format_duration(total_minutes: int) -> str:
    hours, minutes = divmod(total_minutes, 60)
    if hours == 0:
        return f"{minutes}m"
    if minutes == 0:
        return f"{hours}h"
    return f"{hours}h {minutes}m"


def _stops_label(n_stops: int) -> str:
    if n_stops == 0:
        return "direct"
    if n_stops == 1:
        return "1 arrêt"
    return f"{n_stops} arrêts"


def _station_code(name: str) -> str:
    return STATIONS.get(name, name[:3].upper())


def _generate_rows(n_rows: int, rng: random.Random, include_price: bool) -> list[dict[str, object]]:
    weights = [c.weight for c in CORRIDORS]
    start_date = date(2025, 3, 1)
    rows: list[dict[str, object]] = []

    info_labels = [x[0] for x in ADDITIONAL_INFOS]
    info_mults = {x[0]: x[1] for x in ADDITIONAL_INFOS}
    info_weights = [x[2] for x in ADDITIONAL_INFOS]

    for _ in range(n_rows):
        corridor = rng.choices(CORRIDORS, weights=weights, k=1)[0]
        train_type = rng.choice(corridor.allowed_trains)

        # Date sur une fenêtre de 120 jours (printemps - été)
        day_offset = rng.randint(0, 121)
        journey_date = start_date + timedelta(days=day_offset)

        # Nombre d'arrêts cohérent avec le corridor et la gamme
        max_stops = len(corridor.intermediates)
        if "Al Boraq" in train_type:
            n_stops = rng.randint(0, min(2, max_stops))
        elif "Train de Nuit" in train_type:
            n_stops = max(1, min(4, max_stops)) if max_stops > 0 else 0
        else:
            n_stops = rng.randint(0, min(4, max_stops))

        selected_stops = corridor.intermediates[:n_stops]
        route_parts = [_station_code(corridor.depart)]
        for stop_name in selected_stops:
            route_parts.append(_station_code(stop_name))
        route_parts.append(_station_code(corridor.arrivee))
        trajet_str = " → ".join(route_parts)

        # Heure de départ adaptée au type de train
        if "Train de Nuit" in train_type:
            dep_hour = rng.choice([20, 21, 22, 23])
        else:
            dep_hour = rng.choices(
                [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
                weights=[5, 8, 10, 9, 7, 6, 7, 7, 8, 8, 9, 10, 9, 6, 4, 3],
                k=1,
            )[0]
        dep_minute = rng.choice([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55])

        # Durée réelle ajustée selon le type de train et le nombre d'arrêts
        duration_mins = corridor.base_minutes
        if "Al Boraq" in train_type and corridor.distance_km > 350:
            # Combinaison LGV + ligne classique
            duration_mins = int(duration_mins * 0.95)
        elif "Al Boraq" in train_type:
            duration_mins = int(duration_mins * 0.98)
        elif "Train de Nuit" in train_type:
            duration_mins = int(duration_mins * 1.12)

        duration_mins += n_stops * rng.randint(6, 14) + rng.randint(-4, 10)
        duration_mins = max(25, duration_mins)

        dep_dt = datetime.combine(journey_date, datetime.min.time()) + timedelta(hours=dep_hour, minutes=dep_minute)
        arr_dt = dep_dt + timedelta(minutes=duration_mins)
        if arr_dt.date() != dep_dt.date():
            arr_str = arr_dt.strftime("%H:%M %d %b")
        else:
            arr_str = arr_dt.strftime("%H:%M")

        if "Couchette" in train_type:
            info = rng.choices(["Place Couchette", "Tarif Flex", "Aucune info"], weights=[0.6, 0.2, 0.2], k=1)[0]
            info_mult = 1.05 if info == "Place Couchette" else info_mults.get(info, 1.0)
        else:
            info = rng.choices(info_labels, weights=info_weights, k=1)[0]
            info_mult = info_mults[info]

        row: dict[str, object] = {
            "Train_Type": train_type,
            "Date_Voyage": journey_date.strftime("%d/%m/%Y"),
            "Gare_Depart": corridor.depart,
            "Gare_Arrivee": corridor.arrivee,
            "Trajet": trajet_str,
            "Heure_Depart": dep_dt.strftime("%H:%M"),
            "Heure_Arrivee": arr_str,
            "Duree": _format_duration(duration_mins),
            "Nb_Arrets": _stops_label(n_stops),
            "Info_Supplementaire": info,
        }

        if include_price:
            rate = TRAIN_RATE_PER_KM[train_type]
            # Base distance + effet plancher
            base_price = 14.0 + corridor.distance_km * rate
            # Facteur heure de pointe (matin 7h-9h ou fin d'après-midi 17h-19h)
            peak_mult = 1.08 if dep_hour in (7, 8, 17, 18, 19) else 0.96 if dep_hour in (11, 12, 13, 21) else 1.0
            # Facteur week-end (vendredi-dimanche) & haute saison (juin)
            weekend_mult = 1.09 if journey_date.weekday() in (4, 5, 6) else 1.0
            season_mult = 1.10 if journey_date.month == 6 else (1.04 if journey_date.month == 5 else 1.0)
            # Légère décote pour trajets avec plus d'arrêts (plus lents) sauf Al Boraq
            stops_mult = 1.0 - (0.025 * n_stops if "Al Boraq" not in train_type else 0.01 * n_stops)
            noise = rng.uniform(0.95, 1.05)

            price_dh = round(base_price * peak_mult * weekend_mult * season_mult * stops_mult * info_mult * noise)
            row["Prix_DH"] = int(max(22, min(520, price_dh)))

        rows.append(row)

    return rows


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    rng = random.Random(SEED)
    train_df = pd.DataFrame(_generate_rows(N_TRAIN_ROWS, rng, include_price=True))
    test_df = pd.DataFrame(_generate_rows(N_TEST_ROWS, rng, include_price=False))

    train_path = data_dir / "Data_Train.xlsx"
    test_path = data_dir / "Test_set.xlsx"

    train_df.to_excel(train_path, index=False, engine="openpyxl")
    test_df.to_excel(test_path, index=False, engine="openpyxl")

    print(f"Generated {train_path} ({len(train_df)} rows)")
    print(f"Generated {test_path} ({len(test_df)} rows)")
    print(
        f"Prix_DH stats -> min={train_df['Prix_DH'].min()} DH, "
        f"median={train_df['Prix_DH'].median():.0f} DH, "
        f"mean={train_df['Prix_DH'].mean():.1f} DH, "
        f"max={train_df['Prix_DH'].max()} DH"
    )


if __name__ == "__main__":
    main()
