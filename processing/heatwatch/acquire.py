"""Stage 1: read Landsat 8/9 C2 L2 windows from the Planetary Computer open archive.

    python -m heatwatch.acquire

No credentials are needed. Clipped scenes are cached in work/scenes, so reruns are cheap.
"""
from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import rasterio.errors
import requests
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

from . import config as C
from .grid import boundary, grid

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
SAS = "https://planetarycomputer.microsoft.com/api/sas/v1/token/"
ASSETS = ["blue", "green", "red", "nir08", "swir16", "swir22", "lwir11", "qa", "qa_pixel", "qa_radsat"]
GDAL_ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES",
                GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="2",
                CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF,.tif", GDAL_CACHEMAX=64, GDAL_HTTP_CONNECTTIMEOUT="15", GDAL_HTTP_TIMEOUT="60")


def search(collection: str, datetime: str | None = None, query: dict | None = None) -> list[dict]:
    body = {"collections": [collection], "bbox": list(map(float, boundary().total_bounds)), "limit": 500}
    if datetime:
        body["datetime"] = datetime
    if query:
        body["query"] = query
    r = requests.post(STAC, json=body, timeout=90)
    r.raise_for_status()
    data = r.json()
    if any(link["rel"] == "next" for link in data.get("links", [])):
        raise RuntimeError("STAC result was paginated; narrow the search window")
    return data["features"]


def sas_token(collection: str) -> str:
    r = requests.get(SAS + collection, timeout=60)
    r.raise_for_status()
    return r.json()["token"]


def read_window(href: str, token: str, resampling=Resampling.nearest) -> np.ndarray:
    t, h, w = grid()
    with rasterio.Env(**GDAL_ENV), rasterio.open(f"{href}?{token}") as src:
        with WarpedVRT(src, crs=C.CRS, transform=t, height=h, width=w, resampling=resampling,
                       src_nodata=src.nodata, nodata=0) as vrt:
            return vrt.read(1)


def period_scenes(p: C.Period) -> list[dict]:
    start, end = p.window
    items = search("landsat-c2-l2", f"{start}T00:00:00Z/{end}T23:59:59Z", {
        "platform": {"in": ["landsat-8", "landsat-9"]},
        "eo:cloud_cover": {"lt": C.MAX_SCENE_CLOUD},
        "landsat:collection_category": {"eq": "T1"},
    })
    return [i for i in items if "lwir11" in i["assets"]]


def fetch_scene(item: dict, attempts: int = 4) -> str:
    path = C.SCENES / f"{item['id']}.npz"
    if not path.exists():
        for n in range(attempts):
            try:
                token = sas_token("landsat-c2-l2")  # tokens expire, so take a fresh one per attempt
                bands = {a: read_window(item["assets"][a]["href"], token) for a in ASSETS}
                break
            except (rasterio.errors.RasterioError, requests.RequestException):
                if n == attempts - 1:
                    raise
                time.sleep(3 * (n + 1))
        tmp = path.with_suffix(".part.npz")
        np.savez(tmp, **bands)
        tmp.replace(path)
    return item["id"]


def main() -> None:
    C.SCENES.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        found = dict(zip([p.id for p in C.PERIODS], pool.map(period_scenes, C.PERIODS)))
    index = {pid: [{"id": i["id"], "date": i["properties"]["datetime"][:10],
                    "platform": i["properties"]["platform"],
                    "scene_cloud": round(i["properties"]["eo:cloud_cover"], 1),
                    "path": i["properties"]["landsat:wrs_path"], "row": i["properties"]["landsat:wrs_row"]}
                   for i in sorted(items, key=lambda i: i["properties"]["datetime"])]
             for pid, items in found.items()}
    (C.WORK / "scenes.json").write_text(json.dumps(index, indent=1))
    items = [i for v in found.values() for i in v]
    print(f"{len(items)} scenes across {len(C.PERIODS)} periods", flush=True)
    with ThreadPoolExecutor(8) as pool:
        for n, _ in enumerate(pool.map(fetch_scene, items), 1):
            if n % 20 == 0:
                print(n, flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
