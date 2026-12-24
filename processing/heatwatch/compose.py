"""Stage 2: per-pixel median seasonal composites from the cached scenes.

    python -m heatwatch.compose

Writes work/composites/<period>.tif (bands in config.COMPOSITE_BANDS) and <period>.json.
heatwatch.gee_export produces the same layout from Google Earth Engine.
"""
from __future__ import annotations

import json

import numpy as np
import rasterio

from . import config as C
from . import indices as ix
from .grid import grid, municipal_mask

SR = {"blue": "blue", "green": "green", "red": "red", "nir": "nir08", "swir1": "swir16", "swir2": "swir22"}


def write_composite(pid: str, bands: dict[str, np.ndarray], meta: dict) -> None:
    t, h, w = grid()
    C.COMPOSITES.mkdir(parents=True, exist_ok=True)
    with rasterio.open(C.COMPOSITES / f"{pid}.tif", "w", driver="GTiff", height=h, width=w,
                       count=len(C.COMPOSITE_BANDS), dtype="float32", crs=C.CRS, transform=t,
                       nodata=np.nan, compress="deflate", predictor=3) as dst:
        for i, name in enumerate(C.COMPOSITE_BANDS, 1):
            dst.write(bands[name].astype("float32"), i)
            dst.set_band_description(i, name)
    (C.COMPOSITES / f"{pid}.json").write_text(json.dumps(meta, indent=1))


def compose(pid: str) -> str:
    scenes = json.loads((C.WORK / "scenes.json").read_text())[pid]
    inside = municipal_mask()
    used, scenes_px = [], []
    for s in scenes:
        with np.load(C.SCENES / f"{s['id']}.npz") as z:
            lst = ix.surface_temperature_c(z["lwir11"])
            _, cold_share = ix.cold_cloud(lst, ix.clear_mask(z["qa_pixel"], z["qa_radsat"]) & inside)
            cold, _ = ix.cold_cloud(lst, ix.clear_mask(z["qa_pixel"], z["qa_radsat"], 0) & inside)
            clear = ix.clear_mask(z["qa_pixel"], z["qa_radsat"], extra_cloud=cold)[inside]
            fraction = float(clear.mean())
            reason = ("undetected cloud" if cold_share > C.MAX_COLD_FRACTION
                      else "too little clear land" if fraction < C.MIN_CLEAR_FRACTION else None)
            s = {**s, "clear_fraction": round(fraction, 3), "used": reason is None, "rejected": reason}
            used.append(s)
            if not s["used"]:
                continue
            px = {n: np.where(clear, ix.surface_reflectance(z[k][inside]), np.nan).astype("float32") for n, k in SR.items()}
            certain = clear & (z["qa"][inside].astype("float32") * 0.01 <= C.MAX_ST_UNCERTAINTY_K)
            px["lst"] = np.where(certain, lst[inside], np.nan).astype("float32")
            # Indices are computed per scene and then composited.
            px["ndvi"] = ix.ndvi(px["nir"], px["red"])
            px["ndbi"] = ix.ndbi(px["swir1"], px["nir"])
            scenes_px.append(px)

    def full(values, fill=np.nan) -> np.ndarray:
        out = np.full(inside.shape, fill, "float32")
        out[inside] = values
        return out

    meta = {"source": "planetary-computer", "scenes": used}
    if not scenes_px:
        write_composite(pid, {b: full(0 if b == "count" else np.nan) for b in C.COMPOSITE_BANDS}, meta)
        return f"{pid}: no usable scenes"
    out = {n: full(ix.nan_median(np.stack([px[n] for px in scenes_px]))) for n in (*SR, "lst", "ndvi", "ndbi")}
    out["count"] = full(np.isfinite(np.stack([px["lst"] for px in scenes_px])).sum(0), 0)
    write_composite(pid, out, meta)
    cover = np.isfinite(out["lst"][inside]).mean()
    return f"{pid}: {len(scenes_px)}/{len(scenes)} scenes, coverage {cover:.0%}, LST {np.nanmean(out['lst']):.1f}"


def main() -> None:
    # Sequential on purpose: one period can hold ten scenes per band in memory.
    for p in C.PERIODS:
        print(compose(p.id), flush=True)


if __name__ == "__main__":
    main()
