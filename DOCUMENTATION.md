# Documentation Technique — Prédicteur de Prix & Dashboard ONCF (Maroc)

Ce document explique l'architecture complète du projet **ONCF Tarifs ML** : la génération des données d'entraînement et de test, le pipeline Machine Learning en Python (`RandomForestRegressor`), la sérialisation et l'intégration du modèle dans un frontend statique TypeScript/Vite sans backend, ainsi que le déploiement sur Netlify (`app.netlify.com`).

---

## 1. Vue d'ensemble du fonctionnement

Le projet fonctionne en **deux phases distinctes** :

1. **Phase Offline (Python — Data & Entraînement ML)** :
   - Génération des jeux de données ONCF synthétiques réalistes au format Excel (`data/Data_Train.xlsx` et `data/Test_set.xlsx`).
   - Nettoyage, *feature engineering*, encodage et entraînement d'un modèle `RandomForestRegressor` (avec comparaison `DecisionTreeRegressor`) via `scikit-learn`.
   - Exportation du modèle entraîné (arbres de décision + encodeurs + métriques) et des agrégats analytiques en fichiers JSON statiques dans `public/data/`.

2. **Phase Runtime (Navigateur — Frontend Statique 100% Client-Side)** :
   - L'application Vite + TypeScript charge `data/model.json` et `data/dashboard_data.json` au démarrage.
   - Le moteur d'inférence écrit en TypeScript (`src/ml/predictor.ts`) reconstruit exactement le même vecteur de 27 variables numériques que Python et parcourt les 50 arbres de décision directement dans le navigateur, sans aucun serveur Python/API.
   - Le build `dist/` ne contient que du HTML, CSS, JS et JSON statiques prêts pour Netlify ou tout serveur HTTP statique.

```text
[scripts/generate_oncf_data.py]
        │
        ├──► data/Data_Train.xlsx (10 683 trajets avec Prix_DH)
        └──► data/Test_set.xlsx   (2 671 trajets sans Prix_DH)
                   │
                   ▼
[scripts/train_oncf_model.py]  (pandas + scikit-learn)
        │
        ├──► public/data/model.json          (50 arbres RF, encodeurs, métriques, 38 corridors)
        └──► public/data/dashboard_data.json (KPIs + 2 000 trajets échantillonnés)
                   │
                   ▼
[Frontend Vite + TypeScript] (src/services/dataService.ts -> src/ml/predictor.ts -> UI & Chart.js)
        │
        ▼
[Build statique dist/] ──► Déploiement app.netlify.com (netlify.toml)
```

---

## 2. Structure du projet

| Chemin | Rôle |
| --- | --- |
| `data/Data_Train.xlsx` | Jeu d'entraînement ONCF (`10 683` lignes, 11 colonnes dont `Prix_DH`) |
| `data/Test_set.xlsx` | Jeu de test ONCF (`2 671` lignes, 10 colonnes sans `Prix_DH`) |
| `flight_prediction_shan_singh (1).py` | Script d'origine (référence initiale avant adaptation ONCF) |
| `scripts/generate_oncf_data.py` | Générateur reproductible (`SEED = 42`) des fichiers Excel ONCF |
| `scripts/train_oncf_model.py` | Pipeline ML complet et export vers `public/data/*.json` |
| `public/data/model.json` | Modèle Random Forest sérialisé (`1763.5 KB`), encodeurs et métriques |
| `public/data/dashboard_data.json` | Agrégats et échantillon de 2 000 trajets (`634.1 KB`) pour le dashboard |
| `index.html` | Structure HTML sémantique (style ONCF Voyages) |
| `src/styles/main.css` | Thème ONCF Voyages (rouge, violet, lavande, responsive, light/dark) |
| `src/types/oncf.ts` | Interfaces TypeScript strictes du modèle, des trajets et des filtres |
| `src/services/dataService.ts` | Chargement typé de `model.json` et `dashboard_data.json` |
| `src/ml/predictor.ts` | Moteur d'inférence Random Forest JS, filtres et agrégations dynamiques |
| `src/components/charts.ts` | 4 graphiques interactifs `Chart.js` |
| `src/components/ariaValidation.ts` | Validation accessible des formulaires (`:user-invalid` + `aria-live`) |
| `src/main.ts` | Orchestration de l'interface (Prédicteur, Meilleurs tarifs, Dashboard, Tableau) |
| `tests/test_ml_pipeline.py` | Tests Python (`unittest`) sur les `.xlsx`, le JSON et la parité des arbres |
| `tests/predictor.test.ts` | Tests TypeScript (`vitest`) sur `predictor.ts` et les filtres |
| `netlify.toml` | Configuration de build (`npm run build`) et publication (`dist`) pour Netlify |

---

## 3. Données d'entraînement (`Data_Train.xlsx`) et de test (`Test_set.xlsx`)

Les données ont été générées par `scripts/generate_oncf_data.py` avec une graine fixe (`SEED = 42`) pour garantir la reproductibilité, tout en conservant la structure logique du cas d'usage d'origine adaptée au réseau ferroviaire marocain (ONCF).

### 3.1 Schéma des colonnes

| Colonne | Type / Format | Description & Exemples |
| --- | --- | --- |
| `Train_Type` | Catégoriel (9 valeurs) | `Al Boraq`, `Al Boraq 1ère Classe`, `Al Atlas`, `Al Atlas 1ère Classe`, `TNR`, `TNR 1ère Classe`, `Train de Nuit`, `Train de Nuit Couchette`, `Supratours + Train` |
| `Date_Voyage` | Texte `DD/MM/YYYY` | Fenêtre de 122 jours à partir du `01/03/2025` (printemps – été) |
| `Gare_Depart` | Catégoriel (14 gares) | `Casa-Voyageurs`, `Casa-Port`, `Rabat-Agdal`, `Rabat-Ville`, `Kénitra`, `Tanger-Ville`, `Fès`, `Meknès`, `Marrakech`, `Settat`, `El Jadida`, `Oujda`, `Nador`, `Agadir (Supratours)` |
| `Gare_Arrivee` | Catégoriel (14 gares) | Mêmes 14 gares marocaines |
| `Trajet` | Texte | Suite de codes gares ex. `CASA-VOY → RBA-AGD → KEN → TNG` |
| `Heure_Depart` | Texte `HH:MM` | Heure de départ (ex. `09:00`, ou `20:00`–`23:55` pour les trains de nuit) |
| `Heure_Arrivee` | Texte `HH:MM` ou `HH:MM DD MMM` | Heure d'arrivée (inclut le jour suivant pour les trajets nocturnes) |
| `Duree` | Texte | Format `Xh Ym`, `Xh` ou `Ym` (ex. `2h 10m`, `50m`, `5h`) |
| `Nb_Arrets` | Ordinal (5 niveaux) | `direct`, `1 arrêt`, `2 arrêts`, `3 arrêts`, `4 arrêts` |
| `Info_Supplementaire` | Catégoriel (6 valeurs) | `Aucune info`, `Tarif Flex`, `Tarif Yalla`, `Carte Jeune (-30%)`, `Bagage inclus`, `Place Couchette` |
| `Prix_DH` *(Train uniquement)* | Entier (MAD / DH) | Prix du billet en Dirhams marocains (`30 DH` à `520 DH`) |

### 3.2 Répartition et logique tarifaire

- **Volume :**
  - `Data_Train.xlsx` : **10 683 lignes** (avec `Prix_DH`), aucune valeur manquante.
  - `Test_set.xlsx` : **2 671 lignes** (sans `Prix_DH`), générées sur les **38 corridors** ONCF modélisés.
- **Statistiques observées sur `Prix_DH` (`Data_Train.xlsx`) :**
  - Minimum : **`30 DH`**
  - Médiane : **`177 DH`**
  - Moyenne : **`192.8 DH`**
  - Maximum : **`520 DH`**
- **Logique de tarification modélisée :**
  - Coût kilométrique de base selon `Train_Type` (`TRAIN_RATE_PER_KM`, de `0.43 DH/km` en `TNR` à `1.12 DH/km` en `Al Boraq 1ère Classe`) + plancher fixe (`14 DH`).
  - Modulation par heure de pointe (`7h–8h`, `17h–19h` : `+8%` vs heures creuses `-4%`), week-end (`vendredi–dimanche` : `+9%`), saison (`mai` `+4%`, `juin` `+10%`), nombre d'arrêts, tarif/réduction (`Tarif Yalla` `×0.76`, `Carte Jeune (-30%)` `×0.74`, `Tarif Flex` `×1.12`), et léger bruit aléatoire (`±5%`).

---

## 4. Pipeline Machine Learning (`scripts/train_oncf_model.py`)

### 4.1 Nettoyage et Feature Engineering (27 variables)

La fonction `build_feature_dataframe()` transforme chaque ligne brute en un vecteur numérique déterministe de **27 features** dans un ordre fixe (`feature_names`) :

1. **Variables temporelles extraites :**
   - Depuis `Date_Voyage` : `Jour_Voyage` (1–31), `Mois_Voyage` (3–7), `Jour_Semaine` (`0` = lundi à `6` = dimanche via `.dt.day_of_week`).
   - Depuis `Heure_Depart` et `Heure_Arrivee` : `Heure_Depart_h`, `Heure_Depart_m`, `Heure_Arrivee_h`, `Heure_Arrivee_m`.
   - Depuis `Duree` (`parse_duration_to_hm`) : `Duree_heures`, `Duree_mins`.
2. **Encodages catégoriels (fidèles à l'approche du script initial) :**
   - **One-Hot Encoding** sur `Gare_Depart` : 14 colonnes binaires triées alphabétiquement (`Depart_Agadir (Supratours)` … `Depart_Tanger-Ville`).
   - **Target-Guided Ordinal Encoding** (ordonné par moyenne croissante de `Prix_DH` sur le dataset d'entraînement) :
     - `Train_Type` → entier `0..8`
     - `Gare_Arrivee` → entier `0..13`
     - `Info_Supplementaire` → entier `0..5`
   - **Label Encoding manuel** sur `Nb_Arrets` (`STOPS_MAP`) : `direct: 0`, `1 arrêt: 1`, `2 arrêts: 2`, `3 arrêts: 3`, `4 arrêts: 4`.

### 4.2 Entraînement, évaluation et comparaison des modèles

Les données sont découpées via `train_test_split(X, y, test_size=0.25, random_state=42)` (75% entraînement / 25% test).

| Modèle | Hyperparamètres principaux | R² Train | R² Test | MAE (DH) | RMSE (DH) | MAPE (%) |
| --- | --- | --- | --- | --- | --- | --- |
| **RandomForestRegressor** *(retenu)* | `n_estimators=50`, `max_depth=12`, `min_samples_leaf=3`, `random_state=42` | **0.9934** | **0.9874** | **9.31 DH** | **13.55 DH** | **5.19%** |
| DecisionTreeRegressor *(comparatif)* | `max_depth=12`, `min_samples_leaf=3`, `random_state=42` | 0.9917 | 0.9783 | 11.28 DH | 17.74 DH | 6.19% |

> **Note de conception :** Le plafond `max_depth=12` et `n_estimators=50` évite le surapprentissage tout en maintenant `public/data/model.json` à `1.76 MB` (~300 KB compressé Gzip sur Netlify).

Les **10 variables les plus influentes** dans le Random Forest entraîné sont :
1. `Train_Type` : **56.67%**
2. `Duree_heures` : **29.69%**
3. `Info_Supplementaire` : **3.89%**
4. `Duree_mins` : **2.24%**
5. `Gare_Arrivee` : **1.45%**
6. `Depart_Casa-Voyageurs` : **0.96%**
7. `Depart_Rabat-Agdal` : **0.90%**
8. `Depart_Fès` : **0.90%**
9. `Heure_Depart_h` : **0.80%**
10. `Jour_Semaine` : **0.53%**

En fin d'entraînement, le script vérifie également l'inférence sur les `2 671` lignes de `data/Test_set.xlsx` (prix moyen prédit : `193.2 DH`).

---

## 5. Intégration du modèle dans le Frontend Statique

Un hébergement statique (`app.netlify.com`) ne permet pas d'exécuter un runtime Python `scikit-learn` directement côté serveur sans backend séparé. Le modèle est donc **compilé en JSON** et exécuté nativement en TypeScript.

### 5.1 Format de sérialisation (`public/data/model.json`)

La fonction `serialize_tree()` extrait pour chacun des 50 arbres de `rf_model.estimators_` la structure interne `tree_` de `scikit-learn` sous forme de 5 tableaux plats :

- `cl` (`children_left`) : indice du fils gauche (`-1` pour une feuille)
- `cr` (`children_right`) : indice du fils droit
- `f` (`feature`) : indice de la feature testée au nœud (`0..26`)
- `th` (`threshold`) : seuil numérique de coupure (arrondi à 4 décimales)
- `v` (`value`) : valeur prédite en DH à ce nœud (arrondie à 2 décimales)

Le fichier `model.json` embarque aussi :
- `feature_names` : ordre exact des 27 colonnes attendu par les arbres
- `encoders` : tables de correspondance (`depart_stations`, `arrivee_stations`, `train_type_map`, `arrivee_map`, `stops_map`, `info_map`)
- `metrics` et `feature_importances` : affichées dans le Dashboard
- `corridors` : catalogue des 38 liaisons ONCF (durée médiane, arrêts typiques, gammes disponibles, prix min/moy/max observés) utilisé pour l'auto-complétion du formulaire et la section « Meilleurs tarifs ».

### 5.2 Moteur d'inférence TypeScript (`src/ml/predictor.ts`)

1. **Chargement (`src/services/dataService.ts`)** : `loadOncfBundle()` charge en parallèle `data/model.json` et `data/dashboard_data.json` via `import.meta.env.BASE_URL` (compatible racine Netlify et sous-dossiers `./` grâce à `base: './'` dans `vite.config.ts`).
2. **Construction du vecteur (`buildFeatureVector`)** :
   - Calcule `Jour_Voyage`, `Mois_Voyage` et `Jour_Semaine` dans `parseDateParts()` avec la correspondance exacte Python (`(utcDate.getUTCDay() + 6) % 7`, afin que lundi = `0` et dimanche = `6`).
   - Calcule l'heure d'arrivée estimée (`computeArrivalTime`) à partir de `heureDepart` + `dureeMins`.
   - Applique les mêmes dictionnaires d'encodage `encoders` et produit le tableau de 27 nombres dans l'ordre exact de `model.feature_names`.
3. **Évaluation des arbres (`evaluateTree` & `predictTicketPrice`)** :
   - Chaque arbre est parcouru itérativement (`val <= threshold ? cl[node] : cr[node]`) jusqu'à atteindre une feuille (`cl[node] === -1`).
   - La prédiction finale est la **moyenne des 50 arbres**, accompagnée de l'intervalle **P10–P90** calculé sur la distribution des 50 prédictions individuelles.
   - `predictTicketPrice()` évalue également les autres gammes disponibles sur le même corridor (`trainComparison`) pour permettre une comparaison instantanée (`TNR`, `Al Atlas`, `Al Boraq`, 1ère/2ème classe).

### 5.3 Dashboard analytique & filtres dynamiques

- `public/data/dashboard_data.json` contient un échantillon stratifié de `2 000` trajets issus de `Data_Train.xlsx`.
- `filterTrips()` et `computeFilteredStats()` recalculent instantanément en mémoire à chaque modification de filtre (`Gare de départ`, `Gare d'arrivée`, `Type de train`, `Nombre d'arrêts`, `Tarif / Info`, `Prix max`, `Recherche texte`) :
  - Les 4 KPIs (trajets filtrés, prix moyen en DH, plage min–max, durée moyenne)
  - 3 graphiques `Chart.js` dynamiques (`Prix moyen par type de train`, `Impact des arrêts`, `Volume & tarif par tranche horaire`) + le graphique `Importance des variables (%)`
  - Le tableau paginé (25 lignes/page) avec action **« Simuler »** qui injecte les paramètres du trajet choisi directement dans le prédicteur.

---

## 6. Commandes utiles, Tests & Déploiement Netlify

### 6.1 Régénérer les données et ré-entraîner le modèle (Python)

```bash
# Générer data/Data_Train.xlsx et data/Test_set.xlsx
.venv/bin/python scripts/generate_oncf_data.py

# Entraîner le RandomForest et exporter public/data/model.json & dashboard_data.json
.venv/bin/python scripts/train_oncf_model.py

# Exécuter les tests Python (schéma Excel, métriques, parité d'inférence)
.venv/bin/python -m unittest discover -s tests -v
```

### 6.2 Développement, tests et build Frontend (Node / Vite)

```bash
# Installer les dépendances JS
npm install

# Lancer le serveur de développement local
npm run dev

# Vérifier le typage TypeScript, lancer les tests Vitest et générer dist/
npm run typecheck && npm test && npm run build

# Prévisualiser le build statique dist/ localement
npm run preview
```

### 6.3 Déploiement sur `app.netlify.com`

Le fichier `netlify.toml` configure automatiquement Netlify :
- **Build command :** `npm run build`
- **Publish directory :** `dist`
- **En-têtes HTTP :** mise en cache des fichiers `/data/*.json` (`Cache-Control: public, max-age=3600`).

Vous pouvez déployer :
- **Via Git** (recommandé) : poussez le dépôt sur GitHub/GitLab/Bitbucket et importez-le dans `app.netlify.com`.
- **Via Netlify Drop** : glissez-déposez directement le dossier `dist/` généré par `npm run build` sur `app.netlify.com/drop`.
