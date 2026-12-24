"""Pure scaling, masking and index functions (no I/O), covered by unit tests."""
from __future__ import annotations

import numpy as np
from scipy.ndimage import binary_dilation

from . import config as C


def surface_temperature_c(dn: np.ndarray) -> np.ndarray:
    """Collection 2 Level-2 ST_B10 digital numbers to degrees Celsius."""
    dn = np.asarray(dn, dtype="float32")
    return np.where((dn >= 293) & (dn <= 61440), dn * C.ST_SCALE + C.ST_OFFSET - 273.15, np.nan)


def surface_reflectance(dn: np.ndarray) -> np.ndarray:
    dn = np.asarray(dn, dtype="float32")
    return np.where((dn >= 7273) & (dn <= 43636), dn * C.SR_SCALE + C.SR_OFFSET, np.nan)


def normalized_difference(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    total = a + b
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(total > 0, (a - b) / total, np.nan)


def ndvi(nir, red):
    return normalized_difference(nir, red)


def ndbi(swir1, nir):
    return normalized_difference(swir1, nir)


def clear_mask(qa_pixel: np.ndarray, qa_radsat: np.ndarray, buffer_px: int = C.CLOUD_BUFFER_PX,
               extra_cloud: np.ndarray | None = None) -> np.ndarray:
    """True where a pixel is free of fill, cloud, cirrus, shadow and saturation.

    `extra_cloud` marks cloud found by other means; it is buffered like flagged cloud.
    """
    qa = np.asarray(qa_pixel, dtype="uint16")
    fill = (qa & 1) > 0
    # bits: 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow
    bad = (qa & 0b11110) > 0
    if extra_cloud is not None:
        bad = bad | (extra_cloud & ~fill)
    if buffer_px and bad.any():
        bad = binary_dilation(bad & ~fill, iterations=buffer_px) | bad
    return ~(fill | bad | (np.asarray(qa_radsat) > 0))


def cold_cloud(lst_c: np.ndarray, clear: np.ndarray) -> tuple[np.ndarray, float]:
    """Implausibly cold pixels among those thought clear, and their share."""
    cold = clear & (np.nan_to_num(lst_c, nan=99) < C.MIN_CLEAR_LST_C)
    return cold, float(cold.sum() / max(clear.sum(), 1))


def nan_median(stack: np.ndarray) -> np.ndarray:
    """Median over axis 0 ignoring NaN. Same result as np.nanmedian, much faster for few layers."""
    ordered = np.sort(np.asarray(stack, dtype="float32"), axis=0)  # NaN sorts last
    n = np.isfinite(ordered).sum(0)
    lo = np.take_along_axis(ordered, np.maximum((n - 1) // 2, 0)[None], 0)[0]
    hi = np.take_along_axis(ordered, np.minimum(n // 2, len(ordered) - 1)[None], 0)[0]
    return np.where(n > 0, (lo + hi) / 2, np.nan)
