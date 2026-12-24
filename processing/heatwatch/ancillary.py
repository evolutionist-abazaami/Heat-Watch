"""Stage 3a: reference labels and elevation on the analysis grid.

ESA WorldCover maps under 0.01 % cropland in Sunyani, so agricultural labels come from the
Digital Earth Africa cropland extent map (2019) and WorldCover supplies the other classes.
"""
from __future__ import annotations

import numpy as np
import rasterio
import requests
from affine import Affine
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

from . import config as C
from .acquire import GDAL_ENV, read_window, sas_token, search
from .grid import boundary, grid

PATH = C.WORK / "ancillary.npz"


def worldcover_fractions(year: int, token: str, items: list[dict]) -> np.ndarray:
    """Fraction of each 30 m cell covered by each Heat Watch class (class, y, x)."""
    t, h, w = grid()
    fine = np.zeros((h * 3, w * 3), "uint8")
    for item in items:
        if not item["properties"]["start_datetime"].startswith(str(year)):
            continue
        with rasterio.Env(**GDAL_ENV), rasterio.open(f"{item['assets']['map']['href']}?{token}") as src:
            with WarpedVRT(src, crs=C.CRS, transform=t * Affine.scale(1 / 3), height=h * 3, width=w * 3,
                           resampling=Resampling.nearest, src_nodata=0, nodata=0) as vrt:
                tile = vrt.read(1)
        fine = np.where(tile > 0, tile, fine)
    out = np.zeros((len(C.LULC_CLASSES), h, w), "float32")
    for code, cls in C.WORLDCOVER_MAP.items():
        out[cls - 1] += (fine == code).reshape(h, 3, w, 3).mean(axis=(1, 3))
    return out


def cropland(asset: str) -> np.ndarray:
    """Fraction of each 30 m cell flagged as cropland by Digital Earth Africa."""
    t, h, w = grid()
    items = requests.get("https://explorer.digitalearth.africa/stac/search", timeout=90, params={
        "collections": "crop_mask", "bbox": ",".join(map(str, boundary().total_bounds)), "limit": 20}).json()["features"]
    fine = np.zeros((h * 3, w * 3), "uint8")
    for item in items:
        if not item["properties"]["datetime"].startswith("2019"):
            continue
        url = item["assets"][asset]["href"].replace(
            "s3://deafrica-services/", "https://deafrica-services.s3.af-south-1.amazonaws.com/")
        with rasterio.Env(**GDAL_ENV), rasterio.open(url) as src:
            with WarpedVRT(src, crs=C.CRS, transform=t * Affine.scale(1 / 3), height=h * 3, width=w * 3,
                           resampling=Resampling.nearest, nodata=255) as vrt:
                fine |= vrt.read(1) == 1
    return fine.reshape(h, 3, w, 3).mean(axis=(1, 3)).astype("float32")


def load() -> dict[str, np.ndarray]:
    if not PATH.exists():
        items, token = search("esa-worldcover"), sas_token("esa-worldcover")
        wc20, wc21 = (worldcover_fractions(y, token, items) for y in (2020, 2021))
        dem = np.zeros(grid()[1:], "float32")
        token = sas_token("cop-dem-glo-30")
        for item in search("cop-dem-glo-30"):
            tile = read_window(item["assets"]["data"]["href"], token, Resampling.bilinear)
            dem = np.where(tile > 0, tile, dem)
        PATH.parent.mkdir(exist_ok=True)
        np.savez_compressed(PATH, wc20=wc20, wc21=wc21, dem=dem, crop=cropland("filtered"), crop_any=cropland("mask"))
    with np.load(PATH) as z:
        return {k: z[k] for k in z.files}


if __name__ == "__main__":
    for k, v in load().items():
        print(k, v.shape, v.mean(axis=(-1, -2)))
