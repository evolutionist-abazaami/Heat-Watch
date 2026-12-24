"""Stage 3b: supervised Random Forest land cover from dry-season composites.

    python -m heatwatch.lulc            # full run
    python -m heatwatch.lulc --quick    # 60 trees on a 5 % pixel sample, prints diagnostics only

Labels come from ESA WorldCover 2020/2021 and the Digital Earth Africa cropland map, NOT from
field data. Accuracy is therefore agreement with those maps in spatially held-out 3 km blocks.

Dry seasons differ in haze, burning and rainfall, so a model trained on 2020/2021 spectra does not
transfer to other years. Each year therefore gets its own model. Its training pixels are the
labelled pixels whose spectra changed least since 2020/2021 relative to the rest of their class
("training sample migration"), which drops places that were probably a different class that year.
Training is area-proportional, not class-balanced, so that mapped areas are not inflated for
rare classes.
"""
from __future__ import annotations

import json
import shutil
import sys

import numpy as np
import rasterio
from scipy.ndimage import uniform_filter
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import cohen_kappa_score, confusion_matrix

from . import ancillary
from . import config as C
from .grid import municipal_mask

PATH = C.WORK / "lulc.npz"
LABEL_YEARS = (2020, 2021)
PURITY = 0.6  # share of the 30 m cell covered by its label
SAMPLES = 24_000
STABLE_SHARE = 0.6
BLOCK_PX = 100  # 3 km
SEED = 42
FEATURES = ["blue", "green", "red", "nir", "swir1", "swir2", "ndvi", "ndbi", "mndwi", "bsi", "ndvi_5x5", "ndbi_5x5", "bsi_5x5"]
DRIFT = [FEATURES.index(n) for n in ("ndvi", "ndbi", "mndwi", "bsi")]
MAPPED = [c["id"] for c in C.LULC_CLASSES if c["mapped"]]


def features(year: int) -> np.ndarray:
    """(feature, municipal pixel) array, NaN where the year has no clear observation."""
    inside = municipal_mask()
    with rasterio.open(C.COMPOSITES / f"{year}-dry.tif") as src:
        b = {n: src.read(C.COMPOSITE_BANDS.index(n) + 1)[inside] for n in FEATURES[:8]}
    with np.errstate(divide="ignore", invalid="ignore"):
        b["mndwi"] = (b["green"] - b["swir1"]) / (b["green"] + b["swir1"])
        up, down = b["swir1"] + b["red"], b["nir"] + b["blue"]
        b["bsi"] = (up - down) / (up + down)
    full = np.zeros(inside.shape, "float32")
    for n in ("ndvi", "ndbi", "bsi"):
        ok = np.isfinite(b[n])
        full[inside] = ok
        weight = uniform_filter(full, 5)[inside]
        full[inside] = np.where(ok, b[n], 0)
        b[f"{n}_5x5"] = np.where(ok, uniform_filter(full, 5)[inside] / np.maximum(weight, 1e-6), np.nan)
    return np.stack([b[n].astype("float32") for n in FEATURES])


def labels(anc: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Reference class and a flag for pixels clean enough to train on."""
    inside = municipal_mask()
    w20, w21 = anc["wc20"][:, inside], anc["wc21"][:, inside]
    crop, crop_any = anc["crop"][inside], anc["crop_any"][inside]
    first, second = w20.argmax(0) + 1, w21.argmax(0) + 1
    label = np.where(np.isin(second, (3, 4, 6)) & (crop >= 0.5), 3, second)
    clean = np.where(label == 3, crop >= PURITY, (first == second) & (w21.max(0) >= PURITY))
    return label, clean & ((label != 4) | (crop_any < 0.5))  # possible cropland is not a grassland label


def migrate(now: np.ndarray, base: np.ndarray, y: np.ndarray, share: float) -> np.ndarray:
    """Keep the `share` of each class whose spectra moved least, after removing the class-wide shift."""
    keep = np.zeros(len(y), bool)
    drift = (now - base)[:, DRIFT]
    for c in np.unique(y):
        idx = np.flatnonzero((y == c) & np.isfinite(drift).all(1))
        d = drift[idx]
        centre = np.median(d, axis=0)
        spread = np.median(np.abs(d - centre), axis=0) + 1e-6
        distance = np.sqrt((((d - centre) / spread) ** 2).sum(1))
        keep[idx[distance <= np.quantile(distance, share)]] = True
    return keep


def predict(model, x: np.ndarray) -> np.ndarray:
    """Class probabilities (class, pixel) in chunks, which keeps peak memory low."""
    out = np.full((len(MAPPED), x.shape[1]), np.nan, "float32")
    cells = np.flatnonzero(np.isfinite(x).all(0))
    for i in range(0, len(cells), 50_000):
        part = cells[i:i + 50_000]
        p = model.predict_proba(x[:, part].T)
        for j, c in enumerate(model.classes_):
            out[MAPPED.index(c), part] = p[:, j]
    return out


def smooth_label(prob: np.ndarray, inside: np.ndarray) -> np.ndarray:
    """3 x 3 probability smoothing then arg-max; 0 = no data."""
    ok = np.isfinite(prob[0])
    full = np.zeros(inside.shape, "float32")
    best, label = np.full(len(ok), -1.0, "float32"), np.zeros(len(ok), "uint8")
    for c, p in zip(MAPPED, prob):
        full[inside] = np.where(ok, p, 0)
        s = uniform_filter(full, 3)[inside]
        label = np.where(s > best, c, label)
        best = np.maximum(s, best)
    out = np.zeros(inside.shape, "uint8")
    out[inside] = np.where(ok, label, 0)
    return out


def main(quick: bool = False) -> None:
    rng = np.random.default_rng(SEED)
    inside = municipal_mask()
    by, bx = np.indices(inside.shape) // BLOCK_PX
    block = (by * 1000 + bx)[inside]
    ids = np.unique(block)
    held_out = np.isin(block, rng.choice(ids, round(len(ids) * 0.3), replace=False))

    label, clean = labels(ancillary.load())
    for c in C.LULC_CLASSES:
        n = int((clean & (label == c["id"])).sum())
        if (n >= C.MIN_TRAINING_PIXELS) != c["mapped"]:
            raise RuntimeError(f"config says mapped={c['mapped']} for {c['key']}, but {n} training pixels exist")
    pick = rng.choice(np.flatnonzero(clean & ~held_out & np.isin(label, MAPPED)), SAMPLES, replace=False)
    y = label[pick]
    subset = rng.choice(len(label), len(label) // 20, replace=False) if quick else slice(None)

    years = [q for q in range(C.FIRST_YEAR, C.LAST_YEAR + 1)]
    base = np.nanmean([features(q)[:, pick].T for q in LABEL_YEARS], axis=0)
    prob, usable = {}, []
    parts = C.WORK / "lulc_parts"  # finished years, so an interrupted run resumes; removed on success
    parts.mkdir(exist_ok=True)
    for q in years:
        if not quick and (parts / f"{q}.npy").exists():
            prob[q] = np.load(parts / f"{q}.npy")
            usable.append(q)
            continue
        x = features(q)
        if np.isfinite(x[0]).mean() < C.COVERAGE_OK:
            print(q, "skipped: too few clear dry-season pixels", flush=True)
            continue
        now = x[:, pick].T
        keep = np.isfinite(now).all(1) if q in LABEL_YEARS else migrate(now, base, y, STABLE_SHARE)
        model = RandomForestClassifier(60 if quick else 200, min_samples_leaf=3, n_jobs=2, random_state=SEED)
        model.fit(now[keep], y[keep])
        prob[q] = predict(model, x[:, subset]).astype("float16")
        usable.append(q)
        if not quick:
            np.save(parts / f"{q}.tmp.npy", prob[q])
            (parts / f"{q}.tmp.npy").replace(parts / f"{q}.npy")
        del x, model
        print("classified", q, int(keep.sum()), "training pixels", flush=True)

    maps = {}
    for q in usable:
        mean = np.nanmean(np.stack([prob[k] for k in (q - 1, q, q + 1) if k in prob]).astype("float32"), axis=0)
        maps[q] = np.where(np.isfinite(mean[0]), np.array(MAPPED)[np.nan_to_num(mean).argmax(0)], 0) if quick else smooth_label(mean, inside)

    flat = {q: m if quick else m[inside] for q, m in maps.items()}
    test = np.flatnonzero(held_out[subset] & (flat[2021] > 0))
    test = rng.choice(test, min(20000, len(test)), replace=False)
    truth, pred = label[subset][test], flat[2021][test]
    cm = confusion_matrix(truth, pred, labels=[c["id"] for c in C.LULC_CLASSES])
    with np.errstate(divide="ignore", invalid="ignore"):
        users, producers = np.diag(cm) / cm.sum(0), np.diag(cm) / cm.sum(1)
    tidy = lambda v: None if not np.isfinite(v) else round(float(v), 3)
    accuracy = {
        "reference": "ESA WorldCover 2021 v200, with cropland from Digital Earth Africa 2019 (10 m, majority resampled to 30 m)",
        "design": "Random area-proportional sample in spatially held-out 3 km blocks (30 % of blocks)",
        "map_year": 2021, "n": int(len(test)),
        "overall": tidy((truth == pred).mean()), "kappa": tidy(cohen_kappa_score(truth, pred)),
        "classes": [{"key": c["key"], "users": tidy(users[i]), "producers": tidy(producers[i]),
                     "reference_n": int(cm[i].sum()), "training_n": int((y == c["id"]).sum())}
                    for i, c in enumerate(C.LULC_CLASSES)],
        "confusion": cm.tolist(),
    }
    print("agreement", accuracy["overall"], "kappa", accuracy["kappa"])
    for i, c in enumerate(C.LULC_CLASSES):
        if c["mapped"]:
            print(f"  {c['key']:12} user {users[i]:.2f} producer {producers[i]:.2f} reference share {cm[i].sum() / cm.sum():.1%}")
    last = flat[usable[-1]]
    for q, m in flat.items():
        shares = " ".join(f"{(m[m > 0] == c).mean():6.1%}" for c in MAPPED)
        print(q, shares, f" built still built in {usable[-1]}: {(last[m == 1] == 1).mean():.0%}")
    if not quick:
        (C.WORK / "accuracy.json").write_text(json.dumps(accuracy, indent=1))
        np.savez_compressed(PATH, **{str(q): m for q, m in maps.items()})
        shutil.rmtree(parts)


if __name__ == "__main__":
    main("--quick" in sys.argv)
