"""CSV validation, parsing and schema detection. Files are processed in memory only."""
import io
import re
import warnings

import numpy as np
import pandas as pd

from app.core.config import get_settings


class CSVValidationError(ValueError):
    pass


def parse_csv(filename: str, content: bytes) -> pd.DataFrame:
    s = get_settings()
    if not filename or not filename.lower().endswith(".csv"):
        raise CSVValidationError("Only .csv files are accepted.")
    if len(content) == 0:
        raise CSVValidationError("The file is empty.")
    if len(content) > s.max_upload_mb * 1024 * 1024:
        raise CSVValidationError(f"File exceeds the {s.max_upload_mb} MB limit.")
    if b"\x00" in content[:4096]:
        raise CSVValidationError("File appears to be binary, not CSV.")

    text = None
    for enc in ("utf-8-sig", "latin-1"):
        try:
            text = content.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise CSVValidationError("Could not decode file.")

    try:
        df = pd.read_csv(io.StringIO(text), sep=None, engine="python", nrows=s.max_rows + 1)
    except Exception as exc:  # pandas raises many parser error types
        raise CSVValidationError(f"Could not parse CSV: {exc}") from exc

    if df.shape[1] < 1 or df.shape[0] < 1:
        raise CSVValidationError("CSV must have a header row and at least one data row.")
    if len(df) > s.max_rows:
        raise CSVValidationError(f"CSV exceeds the {s.max_rows:,} row limit.")
    if df.shape[1] > s.max_columns:
        raise CSVValidationError(f"CSV exceeds the {s.max_columns} column limit.")

    df.columns = [str(c).strip() or f"column_{i}" for i, c in enumerate(df.columns)]
    if len(set(df.columns)) != len(df.columns):
        raise CSVValidationError("CSV contains duplicate column names.")
    return coerce_types(df)


_NUMERIC_CLEAN = re.compile(r"[,$€£%\s]")


def coerce_types(df: pd.DataFrame) -> pd.DataFrame:
    """Convert object columns that are really numbers or dates."""
    df = df.copy()
    for col in df.columns:
        series = df[col]
        if not (series.dtype == object or pd.api.types.is_string_dtype(series)):
            continue
        non_null = series.dropna().astype(str)
        if non_null.empty:
            continue
        cleaned = non_null.str.replace(_NUMERIC_CLEAN, "", regex=True)
        as_num = pd.to_numeric(cleaned, errors="coerce")
        if as_num.notna().mean() >= 0.95:
            df[col] = pd.to_numeric(series.astype(str).str.replace(_NUMERIC_CLEAN, "", regex=True), errors="coerce")
            continue
        if _looks_like_date(col, non_null):
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                parsed = pd.to_datetime(series, errors="coerce", format="mixed")
            if parsed.notna().sum() >= 0.9 * series.notna().sum():
                df[col] = parsed
    return df


def _looks_like_date(col: str, sample: pd.Series) -> bool:
    name_hint = any(k in col.lower() for k in ("date", "time", "month", "period", "day", "created", "updated"))
    head = sample.head(50)
    pattern_hits = head.str.match(r"^\d{1,4}[-/.]\d{1,2}([-/.]\d{1,4})?").mean()
    return name_hint or pattern_hits >= 0.8


def column_kind(series: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(series):
        return "categorical"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "date"
    if pd.api.types.is_numeric_dtype(series):
        return "numeric"
    nunique = series.nunique(dropna=True)
    if nunique <= max(50, int(0.5 * len(series))):
        return "categorical"
    return "text"


def extract_metadata(df: pd.DataFrame) -> dict:
    columns = []
    for col in df.columns:
        s = df[col]
        kind = column_kind(s)
        info = {
            "name": col,
            "kind": kind,
            "dtype": str(s.dtype),
            "missing": int(s.isna().sum()),
            "unique": int(s.nunique(dropna=True)),
        }
        if kind == "numeric" and s.notna().any():
            info.update(min=_num(s.min()), max=_num(s.max()), mean=_num(s.mean()))
        elif kind == "date" and s.notna().any():
            info.update(min=str(s.min().date()), max=str(s.max().date()))
        elif kind == "categorical":
            info["top_values"] = [str(v) for v in s.value_counts().head(5).index]
        columns.append(info)
    return {"columns": columns, "row_count": int(len(df)), "column_count": int(df.shape[1])}


def preview_rows(df: pd.DataFrame, n: int = 10) -> list[dict]:
    head = df.head(n).copy()
    for col in head.columns:
        if pd.api.types.is_datetime64_any_dtype(head[col]):
            head[col] = head[col].dt.strftime("%Y-%m-%d")
    return to_jsonable(head.to_dict(orient="records"))


def _num(v) -> float | None:
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return None
    return round(float(v), 4)


def to_jsonable(obj):
    """Recursively convert numpy/pandas scalars into JSON-safe Python values."""
    if isinstance(obj, dict):
        return {str(k): to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [to_jsonable(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        f = float(obj)
        return None if np.isnan(f) or np.isinf(f) else round(f, 4)
    if isinstance(obj, (pd.Timestamp,)):
        return obj.isoformat()
    if isinstance(obj, np.bool_):
        return bool(obj)
    if obj is pd.NaT:
        return None
    return obj
