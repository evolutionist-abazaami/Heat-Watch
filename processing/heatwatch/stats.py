"""Statistical helpers (no I/O), covered by unit tests."""
from __future__ import annotations

import numpy as np
from scipy import ndimage, stats

from . import config as C


def r(v, n=2):
    return None if v is None or not np.isfinite(v) else round(float(v), n) + 0.0  # + 0.0 turns -0.0 into 0.0


def block_mean(a: np.ndarray, valid: np.ndarray, k: int = 3) -> np.ndarray:
    """Mean over k x k blocks; NaN unless every pixel in the block is valid."""
    h, w = (a.shape[0] // k) * k, (a.shape[1] // k) * k
    v = np.where(valid, a, np.nan)[:h, :w].reshape(h // k, k, w // k, k)
    return v.mean(axis=(1, 3))


def relationship(x: np.ndarray, y: np.ndarray) -> dict | None:
    """Pearson, Spearman and OLS line. No p-value: neighbouring cells are not independent."""
    if len(x) < 100:
        return None
    fit = stats.linregress(x, y)
    return {"n": int(len(x)), "pearson": r(fit.rvalue, 3), "spearman": r(stats.spearmanr(x, y).statistic, 3),
            "slope": r(fit.slope, 3), "intercept": r(fit.intercept, 3), "r2": r(fit.rvalue**2, 3)}


def trend(years: list[int], values: list[float]) -> dict | None:
    """Theil-Sen slope with 95 % interval and the Mann-Kendall (Kendall tau) p-value."""
    if len(years) < 6:
        return None
    slope, intercept, lo, hi = stats.theilslopes(values, years, 0.95)
    k = stats.kendalltau(years, values)
    return {"n": len(years), "slope_per_decade": r(slope * 10, 2), "ci_low": r(lo * 10, 2), "ci_high": r(hi * 10, 2),
            "intercept": r(intercept, 4), "slope": r(slope, 5), "p": r(k.pvalue, 3)}


def coverage_status(coverage: float, scenes: int) -> str:
    if coverage < C.COVERAGE_MIN:
        return "unavailable"
    if coverage < C.COVERAGE_OK or scenes < C.MIN_SCENES_OK:
        return "limited"
    return "ok"


def reference_areas(built: np.ndarray, water: np.ndarray, dem: np.ndarray, inside: np.ndarray):
    """Fixed urban and rural reference masks from built-up fraction, distance and elevation."""
    size = round(C.URBAN_WINDOW_M / C.RES) | 1
    weight = ndimage.uniform_filter(inside.astype("float32"), size)
    density = ndimage.uniform_filter(np.where(inside, built, 0).astype("float32"), size) / np.maximum(weight, 1e-6)
    core = (density >= C.URBAN_FRACTION) & inside
    lab, n = ndimage.label(core)
    areas = ndimage.sum_labels(core, lab, range(1, n + 1)) * C.RES**2 / 1e6
    urban = np.isin(lab, 1 + np.flatnonzero(areas >= C.URBAN_MIN_AREA_KM2)) & ~water
    if not urban.any():
        raise RuntimeError("No urban reference area met the definition")
    far = ndimage.distance_transform_edt(~urban) * C.RES > C.RURAL_BUFFER_M
    elev = float(np.median(dem[urban]))
    rural = inside & far & (density <= C.RURAL_MAX_BUILT) & (np.abs(dem - elev) <= C.RURAL_ELEV_TOL_M) & ~water
    return urban, rural, elev


def persistence(layers: list[np.ndarray], inside: np.ndarray):
    """Share of observed periods in which a pixel exceeded municipal mean + HOT_SD standard deviations."""
    hot = np.zeros(inside.shape, "int16")
    seen = np.zeros(inside.shape, "int16")
    for lst in layers:
        ok = np.isfinite(lst) & inside
        limit = lst[ok].mean() + C.HOT_SD * lst[ok].std()
        seen += ok
        hot += ok & (np.nan_to_num(lst, nan=-99) > limit)
    share = np.where(seen >= C.HOT_MIN_PERIODS, hot / np.maximum(seen, 1), np.nan)
    return share, seen
