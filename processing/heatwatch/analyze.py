"""Stage 4: statistics, hotspots and web-ready Cloud Optimized GeoTIFFs in public/data.

    python -m heatwatch.analyze
"""
from __future__ import annotations

import json
import shutil
from datetime import date

import geopandas as gpd
import numpy as np
import rasterio
import rasterio.shutil
from rasterio.features import shapes
from rasterio.io import MemoryFile
from scipy import ndimage
from shapely.geometry import shape

from . import ancillary
from . import config as C
from . import stats as S
from .grid import boundary, grid, municipal_mask

# Published int16 steps: finer than product uncertainty, coarse enough to compress well.
LAYERS = {"lst": 0.05, "ndvi": 0.005, "ndbi": 0.005}
r = S.r


def write_cog(path, data: np.ndarray, nodata, tags: dict, scale: float = 1.0) -> None:
    t, h, w = grid()
    path.parent.mkdir(parents=True, exist_ok=True)
    profile = dict(height=h, width=w, count=1, dtype=data.dtype, crs=C.CRS, transform=t, nodata=nodata)
    with MemoryFile() as mem:
        with mem.open(driver="GTiff", **profile) as tmp:
            tmp.write(data, 1)
            tmp.scales = (scale,)
            tmp.update_tags(**tags)
        with mem.open() as src:
            rasterio.shutil.copy(src, path, driver="COG", compress="DEFLATE", predictor="YES", level=6,
                                 blocksize=512, overview_resampling="NEAREST")


def quantize(a: np.ndarray, scale: float) -> np.ndarray:
    return np.where(np.isfinite(a), np.round(np.nan_to_num(a) / scale), C.NODATA).astype("int16")


def summary(a: np.ndarray, digits=2) -> dict:
    p = np.percentile(a, [2, 50, 98])
    return {"mean": r(a.mean(), digits), "sd": r(a.std(), digits), "min": r(a.min(), digits), "max": r(a.max(), digits),
            "p2": r(p[0], digits), "median": r(p[1], digits), "p98": r(p[2], digits)}


def nearest_place(geom, places) -> tuple[str, float]:
    """Most prominent place in or within 300 m of a polygon, otherwise the closest one."""
    d = places.distance(geom)
    rank = places["kind"].map({"city": 0, "town": 1, "suburb": 2, "village": 3}).fillna(4)
    best = places.assign(d=d.where(d > 300, 0), rank=rank).sort_values(["d", "rank", "name"]).iloc[0]
    return best["name"], r(best["d"] / 1000, 1)


def hotspots(share, dry_mean_anomaly, lulc, season, places) -> list[dict]:
    t, _, _ = grid()
    hot = np.nan_to_num(share) >= C.HOT_PERSISTENCE
    lab, n = ndimage.label(hot, np.ones((3, 3)))
    feats = []
    for geom, value in shapes(lab.astype("int32"), mask=hot, transform=t, connectivity=8):
        sel = lab == value
        area = sel.sum() * C.RES**2 / 1e4
        if area < C.HOT_MIN_AREA_HA:
            continue
        g = gpd.GeoSeries([shape(geom)], crs=C.CRS)
        near, near_km = nearest_place(g.iloc[0], places)
        cover = np.bincount(lulc[sel], minlength=7)[1:]
        c = g.representative_point().to_crs(4326).iloc[0]
        feats.append({"type": "Feature", "geometry": g.simplify(15).to_crs(4326).iloc[0].__geo_interface__,
                      "properties": {"season": season, "area_ha": r(area, 1), "anomaly": r(np.nanmean(dry_mean_anomaly[sel])),
                                     "persistence": r(np.nanmean(share[sel])), "lon": r(c.x, 5), "lat": r(c.y, 5),
                                     "near": near, "near_km": near_km,
                                     "land_cover": C.LULC_CLASSES[int(cover.argmax())]["key"],
                                     "land_cover_share": r(cover.max() / max(cover.sum(), 1))}})
    feats.sort(key=lambda f: -f["properties"]["area_ha"])
    for i, f in enumerate(feats, 1):
        f["properties"]["id"] = f"{season[0].upper()}{i}"
    return feats


def main() -> None:
    inside = municipal_mask()
    t, h, w = grid()
    anc = ancillary.load()
    lulc = dict(np.load(C.WORK / "lulc.npz"))
    accuracy = json.loads((C.WORK / "accuracy.json").read_text())
    places = gpd.read_file(C.REFERENCE / "places.geojson").to_crs(C.CRS)
    if C.OUT.exists():
        shutil.rmtree(C.OUT)  # generated folder, rebuilt in full every run
    C.OUT.mkdir(parents=True)

    ref_map = lulc["2021"]
    urban, rural, elev = S.reference_areas(anc["wc21"][0], ref_map == 5, anc["dem"], inside)
    ref = np.where(inside, 0, 255).astype("uint8")
    ref[urban], ref[rural] = 1, 2
    write_cog(C.OUT / "rasters" / "reference.tif", ref, 255, {"classes": "1 urban, 2 rural"})

    # Years whose dry season was too cloudy to classify have no map.
    map_years = sorted(int(y) for y in lulc)

    records, lst_by, anomalies = [], {"dry": [], "wet": []}, {"dry": [], "wet": []}
    rng = np.random.default_rng(7)
    for p in C.PERIODS:
        with rasterio.open(C.COMPOSITES / f"{p.id}.tif") as src:
            bands = dict(zip(C.COMPOSITE_BANDS, src.read()))
        meta = json.loads((C.COMPOSITES / f"{p.id}.json").read_text())
        cover_map = lulc[str(min(map_years, key=lambda y: abs(y - p.year)))]
        ok = np.isfinite(bands["lst"]) & np.isfinite(bands["ndvi"]) & np.isfinite(bands["ndbi"]) & inside
        used = [s for s in meta["scenes"] if s["used"]]
        coverage = ok.sum() / inside.sum()
        status = S.coverage_status(coverage, len(used))
        rec = {"id": p.id, "year": p.year, "season": p.season, "window": p.window, "status": status,
               "coverage": r(coverage, 3), "scenes": meta["scenes"], "source": meta["source"],
               "median_observations": r(np.median(bands["count"][inside]), 1), "stats": None, "rasters": None}
        records.append(rec)
        if status == "unavailable":
            continue

        rec["rasters"] = {}
        for name, step in LAYERS.items():
            rel = f"rasters/{p.id}-{name}.tif"
            write_cog(C.OUT / rel, quantize(np.where(ok, bands[name], np.nan), step), C.NODATA,
                      {"variable": name, "period": p.id, "units": "degC" if name == "lst" else "index"}, step)
            rec["rasters"][name] = rel

        lst, ndvi, ndbi = (bands[k][ok] for k in LAYERS)
        st = {"lst": summary(lst), "ndvi": summary(ndvi, 3), "ndbi": summary(ndbi, 3),
              "vegetated_share": r((ndvi >= C.NDVI_VEGETATED).mean(), 4)}
        u, ru = urban & ok, rural & ok
        cu, cr = u.sum() / urban.sum(), ru.sum() / rural.sum()
        st["suhi"] = None
        if min(cu, cr) >= C.COVERAGE_MIN:
            um, rm = bands["lst"][u].mean(), bands["lst"][ru].mean()
            st["suhi"] = {"urban": r(um), "rural": r(rm), "intensity": r(um - rm),
                          "urban_coverage": r(cu), "rural_coverage": r(cr)}
        st["lst_by_class"] = {}
        for c in C.LULC_CLASSES:
            sel = ok & (cover_map == c["id"])
            if sel.sum() >= 100:
                st["lst_by_class"][c["key"]] = {"mean": r(bands["lst"][sel].mean()), "n": int(sel.sum())}
        lo, hi = np.floor(np.percentile(lst, 0.5)), np.ceil(np.percentile(lst, 99.5))
        hist, edges = np.histogram(lst, bins=np.arange(lo, hi + 0.5, 0.5))
        st["histogram"] = [{"from": float(a), "share": r(n / len(lst), 4)} for a, n in zip(edges, hist)]

        land = ok & (cover_map != 5)
        x, y, z = (S.block_mean(bands[k], land) for k in LAYERS)
        good = np.isfinite(x) & np.isfinite(y) & np.isfinite(z)
        x, y, z = x[good], y[good], z[good]
        st["lst_ndvi"], st["lst_ndbi"] = S.relationship(y, x), S.relationship(z, x)
        pick = rng.choice(len(x), min(600, len(x)), replace=False)
        (C.OUT / "samples").mkdir(exist_ok=True)
        (C.OUT / "samples" / f"{p.id}.json").write_text(json.dumps(
            [[r(x[i]), r(y[i], 3), r(z[i], 3)] for i in pick], separators=(",", ":")))
        rec["samples"] = f"samples/{p.id}.json"
        rec["stats"] = st
        if status == "ok":
            layer = np.where(ok, bands["lst"], np.nan)
            lst_by[p.season].append(layer)
            anomalies[p.season].append(layer - lst.mean())
        print(p.id, status, f"{coverage:.0%}", st["lst"]["mean"], st["suhi"], st["lst_ndvi"] and st["lst_ndvi"]["pearson"], flush=True)

    feats, persist = [], {}
    for season, layers in lst_by.items():
        if len(layers) < C.HOT_MIN_PERIODS:
            continue
        share, seen = S.persistence(layers, inside)
        rel = f"rasters/persistence-{season}.tif"
        pct = np.where(np.isfinite(share), np.round(np.nan_to_num(share) * 100), 255).astype("uint8")
        write_cog(C.OUT / rel, pct, 255, {"variable": "hot_persistence_percent", "season": season})
        persist[season] = {"raster": rel, "periods": len(layers)}
        feats += hotspots(share, np.nanmean(np.stack(anomalies[season]), axis=0), ref_map, season, places)
    (C.OUT / "hotspots.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))

    land_cover = []
    for y in map_years:
        m = lulc[str(y)]
        rel = f"rasters/{y}-lulc.tif"
        write_cog(C.OUT / rel, np.where(inside & (m > 0), m, 255).astype("uint8"), 255, {"variable": "lulc", "year": str(y)})
        n = np.bincount(m[inside], minlength=7)
        land_cover.append({"year": y, "raster": rel, "mapped_share": r(n[1:].sum() / inside.sum(), 4),
                           "classes": {c["key"]: {"km2": r(n[c["id"]] * C.RES**2 / 1e6), "share": r(n[c["id"]] / n[1:].sum(), 4)}
                                       for c in C.LULC_CLASSES}})

    trends = {}
    for season in C.SEASONS:
        good = [q for q in records if q["season"] == season and q["status"] == "ok"]
        def series(get):
            pts = [(q["year"], get(q["stats"])) for q in good if get(q["stats"]) is not None]
            return S.trend([a for a, _ in pts], [b for _, b in pts])
        trends[season] = {"lst": series(lambda s: s["lst"]["mean"]), "ndvi": series(lambda s: s["ndvi"]["mean"]),
                          "ndbi": series(lambda s: s["ndbi"]["mean"]),
                          "suhi": series(lambda s: s["suhi"] and s["suhi"]["intensity"])}

    boundary().to_file(C.OUT / "boundary.geojson", driver="GeoJSON", COORDINATE_PRECISION=5)
    shutil.copy(C.REFERENCE / "places.geojson", C.OUT / "places.geojson")
    corners = gpd.GeoSeries.from_xy([t.c, t.c + w * 30, t.c + w * 30, t.c], [t.f, t.f, t.f - h * 30, t.f - h * 30], crs=C.CRS).to_crs(4326)
    catalog = {
        "schema": 1, "kind": "observed", "processed": date.today().isoformat(),
        "area": {"name": "Sunyani Municipality", "region": "Bono Region, Ghana", "km2": r(inside.sum() * C.RES**2 / 1e6, 1),
                 "bounds": [r(v, 5) for v in boundary().total_bounds]},
        "grid": {"crs": C.CRS, "resolution": C.RES, "width": w, "height": h, "origin": [t.c, t.f],
                 "corners": [[r(q.x, 6), r(q.y, 6)] for q in corners]},
        "layers": {k: {"scale": v, "nodata": C.NODATA} for k, v in LAYERS.items()},
        "seasons": C.SEASONS, "classes": C.LULC_CLASSES,
        "metadata": {
            "satellite": "Landsat 8 and Landsat 9 (OLI / TIRS), Collection 2 Level-2, Tier 1",
            "archive": "USGS archive read through Microsoft Planetary Computer",
            "cloud_mask": f"QA_PIXEL fill, dilated cloud, cirrus, cloud and shadow bits plus a {C.CLOUD_BUFFER_PX * 30} m buffer; QA_RADSAT saturation; ST_QA uncertainty <= {C.MAX_ST_UNCERTAINTY_K:g} K; surfaces under {C.MIN_CLEAR_LST_C:g} °C treated as undetected cloud, and scenes with over {C.MAX_COLD_FRACTION:.0%} of them rejected; scenes under {C.MAX_SCENE_CLOUD} % cloud",
            "composite": "Per-pixel median of all clear observations in the seasonal window",
            "resolution": "30 m grid; thermal band acquired at 100 m and resampled to 30 m by USGS",
            "overpass": "About 10:20-10:30 GMT (local time)",
        },
        "reference_areas": {
            "raster": "rasters/reference.tif", "urban_km2": r(urban.sum() * 9e-4), "rural_km2": r(rural.sum() * 9e-4),
            "urban_elevation": r(elev, 0),
            "urban": f"Contiguous areas of at least {C.URBAN_MIN_AREA_KM2:g} km² where built-up land fills at least {C.URBAN_FRACTION:.0%} of the surrounding {C.URBAN_WINDOW_M} m window (ESA WorldCover 2021).",
            "rural": f"Non-water land more than {C.RURAL_BUFFER_M / 1000:g} km from any urban area, under {C.RURAL_MAX_BUILT:.0%} built-up, within {C.RURAL_ELEV_TOL_M} m of the median urban elevation ({elev:.0f} m).",
        },
        "hotspot_method": {"sd": C.HOT_SD, "persistence": C.HOT_PERSISTENCE, "min_periods": C.HOT_MIN_PERIODS, "min_area_ha": C.HOT_MIN_AREA_HA},
        "thresholds": {"coverage_ok": C.COVERAGE_OK, "coverage_min": C.COVERAGE_MIN, "ndvi_vegetated": C.NDVI_VEGETATED, "ndvi_decline": C.NDVI_DECLINE},
        "periods": records, "persistence": persist, "land_cover": land_cover, "accuracy": accuracy, "trends": trends,
        "vectors": {"boundary": "boundary.geojson", "places": "places.geojson", "hotspots": "hotspots.geojson"},
    }
    (C.OUT / "catalog.json").write_text(json.dumps(catalog, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
    size = sum(f.stat().st_size for f in C.OUT.rglob("*") if f.is_file()) / 1e6
    print(f"urban {urban.sum() * 9e-4:.1f} km2, rural {rural.sum() * 9e-4:.1f} km2, hotspots {len(feats)}, {size:.1f} MB")
    print(json.dumps(trends, indent=1))


if __name__ == "__main__":
    main()
