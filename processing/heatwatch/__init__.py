"""Heat Watch processing pipeline."""
import os
import warnings

# The rasters are small; one BLAS thread per process keeps memory use low.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
warnings.filterwarnings("ignore", message="Setting the shape on a NumPy array", category=DeprecationWarning)
warnings.filterwarnings("ignore", message="All-NaN slice encountered", category=RuntimeWarning)
warnings.filterwarnings("ignore", message="Mean of empty slice", category=RuntimeWarning)
