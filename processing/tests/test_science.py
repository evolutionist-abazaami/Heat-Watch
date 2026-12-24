import numpy as np
import pytest

from heatwatch import config as C
from heatwatch import indices as ix
from heatwatch import stats as S


def test_surface_temperature_uses_official_scaling():
    dn = 45000
    assert ix.surface_temperature_c(np.array([dn]))[0] == pytest.approx(dn * 0.00341802 + 149 - 273.15, abs=1e-3)
    assert np.isnan(ix.surface_temperature_c(np.array([0, 65535]))).all()


def test_indices_and_scaling():
    assert ix.surface_reflectance(np.array([10000]))[0] == pytest.approx(0.075)
    assert ix.ndvi(np.array([0.4]), np.array([0.1]))[0] == pytest.approx(0.6)
    assert ix.ndbi(np.array([0.2]), np.array([0.4]))[0] == pytest.approx(-1 / 3)
    assert np.isnan(ix.ndvi(np.array([0.0]), np.array([0.0]))[0])


@pytest.mark.parametrize("bit", [0, 1, 2, 3, 4])
def test_every_masked_qa_bit_removes_the_pixel(bit):
    qa = np.array([[1 << bit, 0b1000000]], "uint16")
    assert ix.clear_mask(qa, np.zeros_like(qa), 0).tolist() == [[False, True]]


def test_cloud_buffer_and_saturation():
    qa = np.zeros((11, 11), "uint16")
    qa[5, 5] = 8
    sat = np.zeros_like(qa)
    sat[0, 0] = 1
    m = ix.clear_mask(qa, sat, 2)
    assert not m[5, 7] and m[5, 8] and not m[0, 0]


def test_fill_does_not_grow():
    qa = np.zeros((5, 5), "uint16")
    qa[0, 0], qa[4, 4] = 1, 8
    assert ix.clear_mask(qa, np.zeros_like(qa), 1)[0, 1]


@pytest.mark.parametrize("layers", [1, 2, 5, 8])
def test_nan_median_matches_numpy(layers):
    rng = np.random.default_rng(layers)
    a = rng.random((layers, 500)).astype("float32")
    a[rng.random(a.shape) < 0.4] = np.nan
    np.testing.assert_allclose(ix.nan_median(a), np.nanmedian(a, axis=0), rtol=1e-6)


def test_period_windows():
    assert C.Period(2024, "dry").window == ("2023-12-01", "2024-02-29")
    assert C.Period(2023, "dry").window == ("2022-12-01", "2023-02-28")
    assert C.Period(2023, "wet").window == ("2023-04-01", "2023-06-30")


def test_rounding_never_yields_negative_zero():
    assert str(S.r(-0.001)) == "0.0" and S.r(np.nan) is None


def test_coverage_gates():
    assert S.coverage_status(0.29, 5) == "unavailable"
    assert S.coverage_status(0.95, 1) == "limited"
    assert S.coverage_status(0.5, 3) == "limited"
    assert S.coverage_status(0.7, 2) == "ok"


def test_block_mean_requires_complete_blocks():
    a = np.arange(36, dtype=float).reshape(6, 6)
    valid = np.ones_like(a, bool)
    valid[0, 0] = False
    b = S.block_mean(a, valid)
    assert np.isnan(b[0, 0]) and b[1, 1] == a[3:, 3:].mean()


def test_relationship_and_trend_recover_known_values():
    x = np.linspace(0, 1, 200)
    fit = S.relationship(x, 40 - 10 * x)
    assert fit["pearson"] == -1 and fit["slope"] == -10
    assert S.relationship(x[:50], x[:50]) is None
    t = S.trend(list(range(2014, 2024)), [30 + 0.05 * i for i in range(10)])
    assert t["slope_per_decade"] == 0.5
    assert S.trend([1, 2, 3], [1, 2, 3]) is None


def test_reference_areas_are_disjoint_and_respect_rules():
    shape = (200, 200)
    built = np.zeros(shape)
    built[20:70, 20:70] = 1
    dem = np.full(shape, 300.0)
    dem[:, 150:] = 400
    inside = np.ones(shape, bool)
    water = np.zeros(shape, bool)
    water[120:130, 20:30] = True
    urban, rural, elevation = S.reference_areas(built, water, dem, inside)
    assert elevation == 300 and urban[45, 45] and not (urban & rural).any()
    assert not rural[:, 150:].any() and not (rural & water).any() and not rural[45, 100]
    assert rural[160, 60]


def test_persistence_needs_enough_observations():
    base = np.random.default_rng(0).normal(30, 1, (40, 40))
    base[5, 5] = 45
    layers = [base.copy() for _ in range(6)]
    for a in layers[:2]:
        a[0, 0] = np.nan
    share, seen = S.persistence(layers, np.ones((40, 40), bool))
    assert share[5, 5] == 1 and seen[0, 0] == 4 and np.isnan(share[0, 0])


def test_sample_migration_drops_pixels_that_changed():
    from heatwatch import lulc

    rng = np.random.default_rng(1)
    y = np.repeat([1, 4], 200)
    base = rng.normal(0.3, 0.01, (400, len(lulc.FEATURES)))
    now = base + 0.1 + rng.normal(0, 0.005, base.shape)  # a class-wide shift must not count as change
    now[:50] += 0.4  # 50 built-up pixels were something else that year
    keep = lulc.migrate(now, base, y, 0.6)
    assert not keep[:50].any() and keep[50:200].sum() == 120 and keep[200:].sum() == 120


def test_cold_cloud_is_found_and_buffered():
    lst = np.full((11, 11), 30.0)
    lst[5, 5], lst[0, 0] = 12, np.nan
    qa = np.zeros((11, 11), "uint16")
    cold, share = ix.cold_cloud(lst, np.ones((11, 11), bool))
    assert cold.sum() == 1 and share == pytest.approx(1 / 121)
    m = ix.clear_mask(qa, qa, 2, cold)
    assert not m[5, 5] and not m[5, 7] and m[5, 8] and m[0, 0]
