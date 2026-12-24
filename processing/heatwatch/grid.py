"""The common 30 m analysis grid and the municipal mask."""
from __future__ import annotations

import math
from functools import lru_cache

import geopandas as gpd
import numpy as np
from affine import Affine
from rasterio.features import geometry_mask

from . import config as C


@lru_cache
def boundary() -> gpd.GeoDataFrame:
    return gpd.read_file(C.BOUNDARY)


@lru_cache
def grid() -> tuple[Affine, int, int]:
    """(transform, height, width); edges sit on the Landsat 30 m + 15 m offset lattice."""
    x0, y0, x1, y1 = boundary().to_crs(C.CRS).total_bounds
    down = lambda v: math.floor((v - 15) / 30) * 30 + 15
    up = lambda v: math.ceil((v - 15) / 30) * 30 + 15
    x0, y0, x1, y1 = down(x0), down(y0), up(x1), up(y1)
    return Affine(30, 0, x0, 0, -30, y1), round((y1 - y0) / 30), round((x1 - x0) / 30)


@lru_cache
def municipal_mask() -> np.ndarray:
    t, h, w = grid()
    return geometry_mask(boundary().to_crs(C.CRS).geometry, (h, w), t, invert=True)
