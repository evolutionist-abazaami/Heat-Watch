"""Study configuration. Every scientific threshold used by the pipeline lives here."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "reference"
WORK = ROOT / "work"
SCENES = WORK / "scenes"
COMPOSITES = WORK / "composites"
OUT = ROOT.parent / "public" / "data"

BOUNDARY = REFERENCE / "sunyani_municipal.geojson"
CRS = "EPSG:32630"  # UTM zone 30N, the native projection of the source scenes
RES = 30.0
NODATA = -32768

FIRST_YEAR, LAST_YEAR = 2014, 2026
# Dry season of year Y runs from 1 December (Y-1) to the end of February Y.
SEASONS = {
    "dry": {"label": "Dry season", "months": "December-February"},
    "wet": {"label": "Wet season", "months": "April-June"},
}

MAX_SCENE_CLOUD = 70  # % scene-wide cloud cover; the pixel mask does the real work
CLOUD_BUFFER_PX = 5  # extra 150 m around flagged cloud and shadow
MIN_CLEAR_FRACTION = 0.05  # skip scenes with < 5 % clear municipal pixels
MAX_ST_UNCERTAINTY_K = 6.0  # ST_QA screening
# QA_PIXEL misses thin and high cloud in the wet season: whole scenes then read 16-19 degC over forest.
# Clear, sunlit land in Sunyani is not that cold at 10:25, so such pixels are treated as cloud, and a
# scene where they are widespread is rejected.
MIN_CLEAR_LST_C = 20.0
MAX_COLD_FRACTION = 0.10

# Coverage gates applied to published statistics
COVERAGE_OK = 0.70
COVERAGE_MIN = 0.30
MIN_SCENES_OK = 2

# Urban / rural reference areas
URBAN_WINDOW_M = 300
URBAN_FRACTION = 0.50
URBAN_MIN_AREA_KM2 = 1.0
RURAL_MAX_BUILT = 0.05
RURAL_BUFFER_M = 1000
RURAL_ELEV_TOL_M = 50

# Hotspots
HOT_SD = 1.5
HOT_PERSISTENCE = 0.75
HOT_MIN_PERIODS = 5
HOT_MIN_AREA_HA = 5.0

NDVI_VEGETATED = 0.5
NDVI_DECLINE = -0.10

ST_SCALE, ST_OFFSET = 0.00341802, 149.0
SR_SCALE, SR_OFFSET = 0.0000275, -0.2

COMPOSITE_BANDS = ["blue", "green", "red", "nir", "swir1", "swir2", "lst", "ndvi", "ndbi", "count"]

LULC_CLASSES = [
    {"id": 1, "key": "built", "label": "Built-up areas", "mapped": True,
     "method": "Random Forest; labels from ESA WorldCover"},
    {"id": 2, "key": "forest", "label": "Forest / dense vegetation", "mapped": True,
     "method": "Random Forest; labels from ESA WorldCover (tree cover, which includes cashew, cocoa and other tree crops)"},
    {"id": 3, "key": "agriculture", "label": "Agricultural land", "mapped": True,
     "method": "Random Forest; labels from Digital Earth Africa cropland extent 2019 (annual crops)"},
    {"id": 4, "key": "grass", "label": "Grassland / sparse vegetation", "mapped": True,
     "method": "Random Forest; labels from ESA WorldCover (grassland and shrubland)"},
    {"id": 5, "key": "water", "label": "Water bodies / wetlands", "mapped": False,
     "method": "Not mapped: neither the reference maps nor the Landsat record shows a persistent open-water pixel at 30 m"},
    {"id": 6, "key": "bare", "label": "Bare land", "mapped": False,
     "method": "Not mapped: fewer than 200 pure training pixels exist, and the 2020 and 2021 reference maps disagree about them"},
]
MIN_TRAINING_PIXELS = 200
# ESA WorldCover code -> Heat Watch class
WORLDCOVER_MAP = {10: 2, 95: 2, 20: 4, 30: 4, 40: 3, 50: 1, 60: 6, 80: 5, 90: 5}


@dataclass(frozen=True)
class Period:
    year: int
    season: str

    @property
    def id(self) -> str:
        return f"{self.year}-{self.season}"

    @property
    def window(self) -> tuple[str, str]:
        if self.season == "dry":
            leap = self.year % 4 == 0 and (self.year % 100 != 0 or self.year % 400 == 0)
            return f"{self.year - 1}-12-01", f"{self.year}-02-{29 if leap else 28}"
        return f"{self.year}-04-01", f"{self.year}-06-30"


PERIODS = [Period(y, s) for y in range(FIRST_YEAR, LAST_YEAR + 1) for s in SEASONS]
