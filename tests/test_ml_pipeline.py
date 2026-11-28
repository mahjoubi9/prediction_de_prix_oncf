"""Tests de validation du dataset ONCF, du modèle ML et de la parité d'inférence JSON."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

import pandas as pd

from scripts.train_oncf_model import STOPS_MAP, build_feature_dataframe, parse_duration_to_hm

ROOT = Path(__file__).resolve().parent.parent


def eval_serialized_tree(tree: dict[str, list[float | int]], features: list[float]) -> float:
    idx = 0
    while tree["cl"][idx] != -1:
        feat_idx = int(tree["f"][idx])
        threshold = float(tree["th"][idx])
        idx = int(tree["cl"][idx]) if features[feat_idx] <= threshold else int(tree["cr"][idx])
    return float(tree["v"][idx])


class TestOncfPipeline(unittest.TestCase):
    def test_excel_datasets_schema_and_values(self) -> None:
        train_df = pd.read_excel(ROOT / "data" / "Data_Train.xlsx", engine="openpyxl")
        test_df = pd.read_excel(ROOT / "data" / "Test_set.xlsx", engine="openpyxl")

        expected_cols = [
            "Train_Type",
            "Date_Voyage",
            "Gare_Depart",
            "Gare_Arrivee",
            "Trajet",
            "Heure_Depart",
            "Heure_Arrivee",
            "Duree",
            "Nb_Arrets",
            "Info_Supplementaire",
        ]
        self.assertEqual(list(train_df.columns), [*expected_cols, "Prix_DH"])
        self.assertEqual(list(test_df.columns), expected_cols)
        self.assertEqual(len(train_df), 10_683)
        self.assertEqual(len(test_df), 2_671)
        self.assertFalse(train_df.isnull().any().any())
        self.assertFalse(test_df.isnull().any().any())
        self.assertTrue((train_df["Prix_DH"] >= 20).all())
        self.assertTrue((train_df["Prix_DH"] <= 600).all())
        self.assertIn("Casa-Voyageurs", set(train_df["Gare_Depart"]))
        self.assertIn("Al Boraq", set(train_df["Train_Type"]))

    def test_exported_model_and_dashboard_json(self) -> None:
        model = json.loads((ROOT / "public" / "data" / "model.json").read_text(encoding="utf-8"))
        dashboard = json.loads((ROOT / "public" / "data" / "dashboard_data.json").read_text(encoding="utf-8"))

        self.assertGreater(model["metrics"]["random_forest"]["r2"], 0.90)
        self.assertEqual(len(model["trees"]), model["n_estimators"])
        self.assertEqual(dashboard["summary"]["total_records"], 10_683)
        self.assertGreater(len(dashboard["trips"]), 500)

    def test_tree_inference_matches_training_scale(self) -> None:
        model = json.loads((ROOT / "public" / "data" / "model.json").read_text(encoding="utf-8"))
        train_df = pd.read_excel(ROOT / "data" / "Data_Train.xlsx", engine="openpyxl").head(50)

        enc = model["encoders"]
        X = build_feature_dataframe(
            train_df,
            enc["depart_stations"],
            enc["train_type_map"],
            enc["arrivee_map"],
            enc["info_map"],
        )
        # Ensure exact column order
        X = X[model["feature_names"]]

        errors = []
        for idx in range(len(X)):
            row_vec = X.iloc[idx].tolist()
            pred = sum(eval_serialized_tree(t, row_vec) for t in model["trees"]) / len(model["trees"])
            actual = float(train_df["Prix_DH"].iloc[idx])
            errors.append(abs(pred - actual))

        mae_sample = sum(errors) / len(errors)
        self.assertLess(mae_sample, 25.0)
        self.assertEqual(STOPS_MAP["direct"], 0)
        self.assertEqual(parse_duration_to_hm("2h 10m"), (2, 10))


if __name__ == "__main__":
    unittest.main()
