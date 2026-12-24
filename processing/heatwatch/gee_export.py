"""Optional alternative to acquire + compose: build the same composites in Google Earth Engine.

    pip install earthengine-api && earthengine authenticate
    python -m heatwatch.gee_export --project YOUR_GCP_PROJECT start     # exports to Google Drive
    # download the GeoTIFFs into processing/work/gee, then
    python -m heatwatch.gee_export --project YOUR_GCP_PROJECT ingest
    python -m heatwatch.lulc && python -m heatwatch.analyze

Thresholds come from config.py, so both routes follow one definition. The two archives hold the
same USGS product, but this route has not been run by the project yet: compare one season with the
Planetary Computer composite before relying on it.
"""
from __future__ import annotations

import argparse
import json

import geopandas as gpd
import numpy as np
import rasterio

from . import config as C
from .compose import write_composite
from .grid import boundary, grid, municipal_mask

FOLDER = "heat-watch"
SR = {"SR_B2": "blue", "SR_B3": "green", "SR_B4": "red", "SR_B5": "nir", "SR_B6": "swir1", "SR_B7": "swir2"}


def collection(ee, p: C.Period, region):
    end = str(np.datetime64(p.window[1]) + 1)  # filterDate excludes its end date
    both = ee.ImageCollection("LANDSAT/LC08/C02/T1_L2").merge(ee.ImageCollection("LANDSAT/LC09/C02/T1_L2"))
    return both.filterBounds(region).filterDate(p.window[0], end).filter(ee.Filter.lt("CLOUD_COVER", C.MAX_SCENE_CLOUD))


def celsius(ee, img):
    st = img.select("ST_B10")
    return st.updateMask(st.gte(293).And(st.lte(61440))).multiply(C.ST_SCALE).add(C.ST_OFFSET).subtract(273.15)


def clear(ee, img, screen_cold=True):
    qa = img.select("QA_PIXEL")
    bad = qa.bitwiseAnd(0b11110).gt(0)
    if screen_cold:
        bad = bad.Or(celsius(ee, img).lt(C.MIN_CLEAR_LST_C).unmask(0))
    if C.CLOUD_BUFFER_PX:
        bad = bad.focalMax(kernel=ee.Kernel.manhattan(C.CLOUD_BUFFER_PX), iterations=1)
    return bad.Not().And(qa.bitwiseAnd(1).eq(0)).And(img.select("QA_RADSAT").eq(0)).unmask(0)


def prepare(ee, img, region):
    ok = clear(ee, img)
    dn = img.select(list(SR))
    sr = dn.updateMask(dn.gte(7273).And(dn.lte(43636))).multiply(C.SR_SCALE).add(C.SR_OFFSET).rename(list(SR.values()))
    lst = celsius(ee, img).updateMask(img.select("ST_QA").multiply(0.01).lte(C.MAX_ST_UNCERTAINTY_K)).rename("lst")
    nd = lambda a, b, n: sr.select(a).subtract(sr.select(b)).divide(sr.select(a).add(sr.select(b))).rename(n)
    out = sr.addBands([lst, nd("nir", "red", "ndvi"), nd("swir1", "nir", "ndbi")]).updateMask(ok).toFloat()
    mean = lambda image: image.rename("v").reduceRegion(ee.Reducer.mean(), region, C.RES, C.CRS, maxPixels=1e9).get("v")
    cold = celsius(ee, img).lt(C.MIN_CLEAR_LST_C).updateMask(clear(ee, img, screen_cold=False))
    # A fully clouded scene has no clear pixels to average, so default its cold share to zero.
    cold_share = ee.List([mean(cold), 0]).reduce(ee.Reducer.firstNonNull())
    return out.set({"clear_fraction": mean(ok), "cold_fraction": cold_share, "scene": img.get("LANDSAT_PRODUCT_ID"), "date": img.date().format("YYYY-MM-dd"),
                    "platform": img.get("SPACECRAFT_ID"), "scene_cloud": img.get("CLOUD_COVER"),
                    "path": img.get("WRS_PATH"), "row": img.get("WRS_ROW")})


def start(ee) -> None:
    region = ee.Geometry(gpd.GeoSeries(boundary().geometry).iloc[0].__geo_interface__)
    t, h, w = grid()
    for p in C.PERIODS:
        prepared = collection(ee, p, region).map(lambda i: prepare(ee, i, region))
        names = ["scene", "date", "platform", "scene_cloud", "path", "row", "clear_fraction", "cold_fraction"]
        columns = {n: prepared.aggregate_array(n).getInfo() for n in names}
        reject = lambda clear_share, cold: ("undetected cloud" if cold > C.MAX_COLD_FRACTION
                                            else "too little clear land" if clear_share < C.MIN_CLEAR_FRACTION else None)
        scenes = [{"id": s, "date": d, "platform": pl.lower().replace("_", "-"), "scene_cloud": round(cl, 1), "path": f"{pa:03d}",
                   "row": f"{ro:03d}", "clear_fraction": round(cf or 0, 3), "used": reject(cf or 0, co) is None,
                   "rejected": reject(cf or 0, co)}
                  for s, d, pl, cl, pa, ro, cf, co in zip(*(columns[n] for n in names))]
        (C.WORK / "gee").mkdir(parents=True, exist_ok=True)
        (C.WORK / "gee" / f"{p.id}.json").write_text(json.dumps({"source": "google-earth-engine", "scenes": scenes}, indent=1))
        used = prepared.filter(ee.Filter.gte("clear_fraction", C.MIN_CLEAR_FRACTION)).filter(
            ee.Filter.lte("cold_fraction", C.MAX_COLD_FRACTION))
        if not any(s["used"] for s in scenes):
            print(p.id, "has no usable scenes")
            continue
        image = used.median().addBands(used.select("lst").count().rename("count")).select(C.COMPOSITE_BANDS).toFloat()
        ee.batch.Export.image.toDrive(image=image.unmask(-9999), description=f"heatwatch-{p.id}", fileNamePrefix=p.id, folder=FOLDER,
                                      crs=C.CRS, crsTransform=list(t)[:6], dimensions=f"{w}x{h}", maxPixels=int(1e9)).start()
        print("export started", p.id)


def ingest() -> None:
    inside = municipal_mask()
    for p in C.PERIODS:
        meta = json.loads((C.WORK / "gee" / f"{p.id}.json").read_text())
        path = C.WORK / "gee" / f"{p.id}.tif"
        if path.exists():
            with rasterio.open(path) as src:
                if (src.height, src.width) != inside.shape or src.count != len(C.COMPOSITE_BANDS):
                    raise RuntimeError(f"{path} is not on the Heat Watch grid")
                data = src.read()
            data = np.where((data == -9999) | ~inside, np.nan, data)
        elif any(s["used"] for s in meta["scenes"]):
            raise FileNotFoundError(f"{path} has not been downloaded")
        else:
            data = np.full((len(C.COMPOSITE_BANDS), *inside.shape), np.nan, "float32")
        bands = dict(zip(C.COMPOSITE_BANDS, data))
        bands["count"] = np.nan_to_num(bands["count"])
        write_composite(p.id, bands, meta)
        print("ingested", p.id)


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--project", required=True)
    args.add_argument("step", choices=["start", "ingest"])
    a = args.parse_args()
    if a.step == "ingest":
        ingest()
        return
    import ee
    ee.Initialize(project=a.project)
    start(ee)


if __name__ == "__main__":
    main()
