# Heat Watch

**Urban heat monitoring and climate intelligence for Sunyani, Ghana.**

Heat Watch is a web-based geospatial application that uses Landsat 8 and 9 to monitor seasonal surface heat, vegetation and urban growth in Sunyani Municipality, Bono Region. It ships with a processed, real dataset covering dry seasons (December to February) and wet seasons (April to June) from 2014 to 2026.

## Run the app

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

No account or key is needed. The app reads `public/data`.

| Page | Purpose |
| --- | --- |
| Overview | Key figures, temperature map and calculated observations for one season |
| Heat map | Six layers, hotspots, search, pixel inspection, PNG export |
| Seasonal analysis | Linked dry and wet maps, difference map, paired statistics |
| Urban growth | Land cover for any two years, change maps, class areas, accuracy |
| Vegetation watch | NDVI, change since a baseline year, declining areas |
| Climate analytics | LST against NDVI and NDBI, urban and rural series, trends |
| Reports | PDF report, CSV statistics, PNG maps, GeoTIFF and GeoJSON downloads |
| Data and methods | Metadata, scene lists, definitions, limitations, credits |

## Update the data

The pipeline reads the USGS Collection 2 Level-2 archive through Microsoft Planetary Computer, which needs no credentials. Run it from `processing/`:

```bash
python -m venv .venv
.venv/Scripts/activate              # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

python -m heatwatch.acquire         # 1. clip and cache scenes (about 2.5 GB in work/)
python -m heatwatch.compose         # 2. masked median composites
python -m heatwatch.lulc            # 3. Random Forest land cover
python -m heatwatch.analyze         # 4. statistics, hotspots, GeoTIFFs -> public/data
```

`analyze` replaces the whole `public/data` folder. All thresholds are in [`processing/heatwatch/config.py`](processing/heatwatch/config.py). To add a year, raise `LAST_YEAR` and run the four steps again; cached scenes are reused.

### Google Earth Engine (optional)

`heatwatch.gee_export` builds the same composites in Earth Engine and replaces steps 1 and 2. It needs your own Earth Engine project. **It has not been run yet**, so compare one season with the Planetary Computer composite before relying on it. The commands are at the top of [`gee_export.py`](processing/heatwatch/gee_export.py).

### Supabase (optional)

1. Apply [`supabase/migrations/0001_heat_watch.sql`](supabase/migrations/0001_heat_watch.sql) to a project.
2. From `processing/`, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then run `python -m heatwatch.publish`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see `.env.example`) and rebuild the app.

Tables are publicly readable and only the service role can write. Never put the service role key in the web app.

## Structure

```
processing/heatwatch/   GIS and remote sensing pipeline (Python)
public/data/            Its output: catalog.json, Cloud Optimized GeoTIFFs, GeoJSON
supabase/migrations/    PostGIS schema for the optional backend
src/data/               Data providers, raster decoding, types
src/lib/                Analysis, colour, export and report services (no React)
src/components/         Map, charts and shared UI
src/pages/              One file per page
```

Pages only see the `DataProvider` interface, so the bundled files and Supabase are interchangeable.

## Test

```bash
npm test                            # analysis, dataset integrity, SQL on a real PostGIS engine
npm run build && npm run test:e2e   # browser tests (Microsoft Edge on Windows)
cd processing && python -m pytest   # science functions
```

On other systems, run `npx playwright install chromium` before the browser tests.

## Deploy to Vercel

Import the repository. `vercel.json` sets the framework, page routing and data caching. Add the two `VITE_` variables only if you use Supabase.

## Read this before citing results

- Surface temperature is not air temperature, and Landsat observes only at about 10:25 local time.
- The thermal band is measured at 100 m and resampled to 30 m.
- Wet-season composites rest on very few clear scenes, often from early April. Some seasons have no usable data and are shown as unavailable.
- Land cover is trained on ESA WorldCover and Digital Earth Africa maps, not field data. The stated accuracy is agreement with those maps. The agricultural class is unreliable, and change is likely understated.
- Water and bare land are not mapped, because the municipality has no persistent open water at 30 m and too few clean bare-land training pixels.

Field reference points would improve the land cover maps more than any other addition.

## Credits

Landsat 8/9 Collection 2, courtesy of the U.S. Geological Survey. ESA WorldCover (CC BY 4.0). Digital Earth Africa cropland extent (CC BY 4.0). Copernicus DEM GLO-30. Boundary from geoBoundaries, USAID Ghana HPNO and Ghana Statistical Service (CC BY 4.0). Place names and basemap © OpenStreetMap contributors (ODbL), OpenMapTiles, OpenFreeMap.
