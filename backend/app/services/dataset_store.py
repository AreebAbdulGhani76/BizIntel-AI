"""Dataset loading. The raw CSV is stored in the `datasets` table, so every server instance
(including short-lived serverless ones) can load it. Parsed DataFrames are cached in memory
per process (bounded LRU) so a warm instance doesn't parse the same file twice."""
import threading
from collections import OrderedDict

import pandas as pd
from sqlalchemy import select

from app.core.config import get_settings

_lock = threading.Lock()
_store: "OrderedDict[int, pd.DataFrame]" = OrderedDict()


def put(dataset_id: int, df: pd.DataFrame) -> None:
    with _lock:
        _store[dataset_id] = df
        _store.move_to_end(dataset_id)
        while len(_store) > get_settings().dataset_cache_size:
            _store.popitem(last=False)


def _cached(dataset_id: int) -> pd.DataFrame | None:
    with _lock:
        df = _store.get(dataset_id)
        if df is not None:
            _store.move_to_end(dataset_id)
        return df


def get(dataset_id: int) -> pd.DataFrame | None:
    """The parsed dataset, from the cache or else from the stored CSV. None if it has no stored CSV."""
    df = _cached(dataset_id)
    if df is not None:
        return df
    # Imported here so tests that only use the cache don't need a database.
    from app.database.session import session_scope
    from app.models.models import Dataset
    from app.services.csv_service import parse_csv

    with session_scope() as db:
        row = db.execute(select(Dataset.filename, Dataset.content).where(Dataset.id == dataset_id)).first()
    if row is None or row.content is None:
        return None
    df = parse_csv(row.filename, bytes(row.content))
    put(dataset_id, df)
    return df
