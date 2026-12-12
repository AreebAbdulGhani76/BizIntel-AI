"""In-memory DataFrame cache. Uploaded CSVs are never written to disk; they live
here for the lifetime of the backend process (bounded LRU)."""
import threading
from collections import OrderedDict

import pandas as pd

from app.core.config import get_settings

_lock = threading.Lock()
_store: "OrderedDict[int, pd.DataFrame]" = OrderedDict()


def put(dataset_id: int, df: pd.DataFrame) -> None:
    with _lock:
        _store[dataset_id] = df
        _store.move_to_end(dataset_id)
        while len(_store) > get_settings().dataset_cache_size:
            _store.popitem(last=False)


def get(dataset_id: int) -> pd.DataFrame | None:
    with _lock:
        df = _store.get(dataset_id)
        if df is not None:
            _store.move_to_end(dataset_id)
        return df


def has(dataset_id: int) -> bool:
    with _lock:
        return dataset_id in _store
