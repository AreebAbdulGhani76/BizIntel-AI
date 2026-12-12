"""Deterministic Pandas analysis tools.

Agents may only run tools from these registries. The LLM chooses *which* tools
and *which columns*; every number is computed here in Python. No LLM-generated
code is ever executed.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

import numpy as np
import pandas as pd

from app.services.csv_service import column_kind, to_jsonable

ToolOutput = dict[str, Any]  # {"result": {...}, "charts": [...]}

MAX_CATEGORIES = 10


# --------------------------------------------------------------------------- helpers
def _kinds(df: pd.DataFrame) -> dict[str, str]:
    return {c: column_kind(df[c]) for c in df.columns}


def _cols_of(df: pd.DataFrame, kind: str, focus: list[str] | None = None) -> list[str]:
    kinds = _kinds(df)
    cols = [c for c, k in kinds.items() if k == kind]
    if focus:
        focused = [c for c in focus if c in cols]
        if focused:
            return focused
    return cols


def _chart(chart_id: str, title: str, ctype: str, data: list[dict], x_key: str, series: list[tuple[str, str]]) -> dict:
    return {
        "id": chart_id,
        "title": title,
        "type": ctype,
        "xKey": x_key,
        "series": [{"key": k, "label": label} for k, label in series],
        "data": to_jsonable(data),
    }


def _pick_freq(dates: pd.Series) -> tuple[str, str]:
    span = (dates.max() - dates.min()).days
    if span > 730:
        return "QS", "quarter"
    if span > 60:
        return "MS", "month"
    if span > 14:
        return "W", "week"
    return "D", "day"


def _period_label(ts: pd.Timestamp, unit: str) -> str:
    if unit == "quarter":
        return f"{ts.year}-Q{(ts.month - 1) // 3 + 1}"
    if unit == "month":
        return ts.strftime("%Y-%m")
    return ts.strftime("%Y-%m-%d")


def _pct(a: float, b: float) -> float | None:
    if a is None or b is None or a == 0 or np.isnan(a) or np.isnan(b):
        return None
    return round((b - a) / abs(a) * 100, 2)


def _date_col(df: pd.DataFrame, preferred: str | None = None) -> str | None:
    dates = _cols_of(df, "date")
    if preferred and preferred in dates:
        return preferred
    return dates[0] if dates else None


# --------------------------------------------------------------------------- data analyst tools
def profile_dataset(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    kinds = _kinds(df)
    counts: dict[str, int] = {}
    for k in kinds.values():
        counts[k] = counts.get(k, 0) + 1
    result = {
        "rows": len(df),
        "columns": df.shape[1],
        "column_types": kinds,
        "type_counts": counts,
        "memory_kb": round(df.memory_usage(deep=True).sum() / 1024, 1),
    }
    return {"result": result, "charts": []}


def missing_values(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    total_cells = df.size
    miss = df.isna().sum()
    per_col = [
        {"column": c, "missing": int(m), "missing_pct": round(m / len(df) * 100, 2)}
        for c, m in miss.items()
        if m > 0
    ]
    per_col.sort(key=lambda r: -r["missing"])
    result = {
        "total_missing_cells": int(miss.sum()),
        "missing_cell_pct": round(miss.sum() / total_cells * 100, 2) if total_cells else 0,
        "rows_with_any_missing": int(df.isna().any(axis=1).sum()),
        "columns_with_missing": per_col,
        "complete_columns": int((miss == 0).sum()),
    }
    charts = []
    if per_col:
        charts.append(_chart("missing_values", "Missing values by column (%)", "bar",
                             per_col[:15], "column", [("missing_pct", "Missing %")]))
    return {"result": result, "charts": charts}


def duplicates(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    dup_mask = df.duplicated()
    result: dict[str, Any] = {
        "duplicate_rows": int(dup_mask.sum()),
        "duplicate_pct": round(dup_mask.mean() * 100, 2) if len(df) else 0,
    }
    key_cols = [c for c in (columns or []) if c in df.columns]
    if key_cols:
        key_dups = df.duplicated(subset=key_cols)
        result["key_columns"] = key_cols
        result["duplicate_keys"] = int(key_dups.sum())
    # Columns that look like identifiers but are not unique
    id_like = [c for c in df.columns if c.lower() in ("id",) or c.lower().endswith(("_id", " id", "id"))]
    result["id_columns_with_duplicates"] = [
        {"column": c, "duplicate_values": int(df[c].dropna().duplicated().sum())}
        for c in id_like
        if df[c].dropna().duplicated().any()
    ]
    return {"result": result, "charts": []}


def numeric_summary(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    cols = _cols_of(df, "numeric", columns)[:15]
    if not cols:
        return {"result": {"available": False, "reason": "No numeric columns found."}, "charts": []}
    summary = []
    for c in cols:
        s = df[c].dropna()
        if s.empty:
            continue
        summary.append({
            "column": c,
            "count": int(s.count()),
            "sum": float(s.sum()),
            "mean": float(s.mean()),
            "median": float(s.median()),
            "std": float(s.std()) if len(s) > 1 else 0.0,
            "min": float(s.min()),
            "max": float(s.max()),
            "skew": float(s.skew()) if len(s) > 2 else 0.0,
            "zeros": int((s == 0).sum()),
            "negatives": int((s < 0).sum()),
        })
    corr_pairs = []
    if len(cols) >= 2:
        corr = df[cols].corr(numeric_only=True)
        for i, a in enumerate(cols):
            for b in cols[i + 1:]:
                v = corr.loc[a, b]
                if pd.notna(v) and abs(v) >= 0.6:
                    corr_pairs.append({"a": a, "b": b, "correlation": round(float(v), 3)})
        corr_pairs.sort(key=lambda r: -abs(r["correlation"]))
    return {"result": {"columns": summary, "strong_correlations": corr_pairs[:10]}, "charts": []}


def categorical_distributions(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    cols = [c for c in _cols_of(df, "categorical", columns) if df[c].nunique() >= 2][:8]
    if not cols:
        return {"result": {"available": False, "reason": "No categorical columns found."}, "charts": []}
    dists, charts = [], []
    for c in cols:
        vc = df[c].value_counts(dropna=True)
        top = vc.head(MAX_CATEGORIES)
        entries = [{"value": str(k), "count": int(v), "pct": round(v / len(df) * 100, 2)} for k, v in top.items()]
        dists.append({
            "column": c,
            "unique_values": int(vc.size),
            "top": entries,
            "top_value_share_pct": entries[0]["pct"] if entries else 0,
        })
    for d in dists[:3]:
        charts.append(_chart(f"dist_{d['column']}", f"Distribution of {d['column']}", "bar",
                             d["top"], "value", [("count", "Count")]))
    return {"result": {"distributions": dists}, "charts": charts}


def outlier_detection(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    cols = _cols_of(df, "numeric", columns)[:15]
    out = []
    for c in cols:
        s = df[c].dropna()
        if len(s) < 8:
            continue
        q1, q3 = s.quantile(0.25), s.quantile(0.75)
        iqr = q3 - q1
        if iqr == 0:
            continue
        lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        mask = (s < lo) | (s > hi)
        if mask.any():
            out.append({
                "column": c,
                "outliers": int(mask.sum()),
                "outlier_pct": round(mask.mean() * 100, 2),
                "lower_bound": float(lo),
                "upper_bound": float(hi),
                "extreme_values": [float(v) for v in s[mask].loc[(s[mask] - s.median()).abs().nlargest(5).index]],
            })
    out.sort(key=lambda r: -r["outliers"])
    charts = []
    if out:
        charts.append(_chart("outliers", "Outliers per numeric column (IQR method)", "bar",
                             [{"column": o["column"], "outliers": o["outliers"]} for o in out[:12]],
                             "column", [("outliers", "Outliers")]))
    return {"result": {"method": "IQR (1.5x)", "columns": out}, "charts": charts}


def trend_analysis(df: pd.DataFrame, columns: list[str] | None = None) -> ToolOutput:
    date_col = _date_col(df, next((c for c in (columns or []) if c in df.columns), None))
    if not date_col:
        return {"result": {"available": False, "reason": "No date column found; trends cannot be computed."}, "charts": []}
    value_cols = [c for c in _cols_of(df, "numeric", columns) if c != date_col][:3]
    d = df.dropna(subset=[date_col]).set_index(date_col).sort_index()
    if d.empty:
        return {"result": {"available": False, "reason": "Date column has no valid values."}, "charts": []}
    freq, unit = _pick_freq(d.index.to_series())
    grouped = d[value_cols].resample(freq).sum() if value_cols else pd.DataFrame(index=d.resample(freq).size().index)
    grouped["record_count"] = d.resample(freq).size()
    grouped = grouped.iloc[-36:]
    trends = []
    for c in list(value_cols) + ["record_count"]:
        series = grouped[c].astype(float)
        if len(series) < 2:
            continue
        x = np.arange(len(series))
        slope = float(np.polyfit(x, series.values, 1)[0]) if series.std() > 0 else 0.0
        peak_idx = series.idxmax()
        low_idx = series.idxmin()
        trends.append({
            "column": c,
            "first_period_value": float(series.iloc[0]),
            "last_period_value": float(series.iloc[-1]),
            "change_pct_first_to_last": _pct(series.iloc[0], series.iloc[-1]),
            "direction": "increasing" if slope > 0 else "decreasing" if slope < 0 else "flat",
            "slope_per_period": round(slope, 4),
            "peak_period": _period_label(peak_idx, unit),
            "peak_value": float(series.max()),
            "lowest_period": _period_label(low_idx, unit),
            "lowest_value": float(series.min()),
        })
    data = [{"period": _period_label(idx, unit), **{c: row[c] for c in grouped.columns}} for idx, row in grouped.iterrows()]
    charts = [_chart("trend", f"{unit.title()}ly trend ({date_col})", "line", data, "period",
                     [(c, c) for c in (value_cols or ["record_count"])])]
    return {
        "result": {"date_column": date_col, "granularity": unit, "periods": len(grouped),
                   "date_range": [str(d.index.min().date()), str(d.index.max().date())], "trends": trends},
        "charts": charts,
    }


# --------------------------------------------------------------------------- financial tools
REVENUE_KEYS = ("revenue", "sales", "turnover", "income", "gross", "total_price", "totalprice", "sale_amount")
EXPENSE_KEYS = ("expense", "cost", "cogs", "spend", "expenditure", "opex", "outflow")
PROFIT_KEYS = ("profit", "net_income", "earnings", "ebit")
PRICE_KEYS = ("unit_price", "price", "unitprice")
QTY_KEYS = ("quantity", "qty", "units", "units_sold")


def _match(cols: list[str], keys: tuple[str, ...], exclude: tuple[str, ...] = ()) -> str | None:
    norm = {c: c.lower().replace(" ", "_") for c in cols}
    for k in keys:
        for c, n in norm.items():
            if k in n and not any(e in n for e in exclude):
                return c
    return None


def resolve_financial_columns(df: pd.DataFrame, roles: dict | None = None) -> dict:
    """Map revenue/expense/profit/date roles to real numeric columns.
    Supervisor-provided roles take priority but are validated against the data."""
    roles = roles or {}
    numeric = _cols_of(df, "numeric")
    resolved: dict[str, Any] = {"source": {}}

    for role, keys, excl in (
        ("revenue", REVENUE_KEYS, ("margin", "pct", "percent", "growth")),
        ("expense", EXPENSE_KEYS, ("margin", "pct", "percent", "unit_cost")),
        ("profit", PROFIT_KEYS, ("margin", "pct", "percent")),
    ):
        hinted = roles.get(f"{role}_column")
        if hinted and hinted in numeric:
            resolved[role] = hinted
            resolved["source"][role] = "supervisor"
        else:
            m = _match(numeric, keys, excl)
            resolved[role] = m
            if m:
                resolved["source"][role] = "keyword"

    if not resolved["revenue"]:
        price, qty = _match(numeric, PRICE_KEYS), _match(numeric, QTY_KEYS)
        if price and qty:
            resolved["revenue"] = f"{price} * {qty}"
            resolved["derived_revenue"] = [price, qty]
            resolved["source"]["revenue"] = "derived"
    # Expense-only ledgers usually have a generic "amount" column
    if not resolved["revenue"] and not resolved["expense"]:
        amount = roles.get("expense_column") if roles.get("expense_column") in numeric else _match(numeric, ("amount",))
        if amount and roles.get("dataset_is_expense_ledger"):
            resolved["expense"] = amount
            resolved["source"]["expense"] = "supervisor"

    resolved["date"] = _date_col(df, roles.get("date_column"))
    return resolved


def _financial_frame(df: pd.DataFrame, roles: dict | None) -> tuple[pd.DataFrame, dict]:
    r = resolve_financial_columns(df, roles)
    f = pd.DataFrame(index=df.index)
    if r.get("derived_revenue"):
        p, q = r["derived_revenue"]
        f["revenue"] = df[p] * df[q]
    elif r["revenue"]:
        f["revenue"] = df[r["revenue"]]
    if r["expense"]:
        f["expense"] = df[r["expense"]]
    if r["profit"]:
        f["profit"] = df[r["profit"]]
    elif "revenue" in f and "expense" in f:
        f["profit"] = f["revenue"] - f["expense"]
        r["profit"] = "revenue - expense"
        r["source"]["profit"] = "derived"
    if r["date"]:
        f["date"] = df[r["date"]]
    return f, r


def financial_metrics(df: pd.DataFrame, columns: list[str] | None = None, roles: dict | None = None) -> ToolOutput:
    f, r = _financial_frame(df, roles)
    metrics: dict[str, Any] = {"column_mapping": {k: r.get(k) for k in ("revenue", "expense", "profit", "date")},
                               "mapping_source": r["source"]}
    unavailable = []
    for k in ("revenue", "expense", "profit"):
        if k in f:
            s = f[k].dropna()
            metrics[f"total_{k}"] = float(s.sum())
            metrics[f"average_{k}_per_record"] = float(s.mean()) if len(s) else None
        else:
            unavailable.append(f"total_{k}: no {k} column identified in the dataset")
    if "profit" in f and "revenue" in f and f["revenue"].sum() != 0:
        metrics["profit_margin_pct"] = round(float(f["profit"].sum() / f["revenue"].sum() * 100), 2)
        metrics["loss_making_records"] = int((f["profit"] < 0).sum())
    else:
        unavailable.append("profit_margin_pct: requires both revenue and profit (or expense) columns")
    if "expense" in f and "revenue" in f and f["revenue"].sum() != 0:
        metrics["expense_ratio_pct"] = round(float(f["expense"].sum() / f["revenue"].sum() * 100), 2)
    metrics["cannot_calculate"] = unavailable
    charts = []
    totals = [{"metric": k.title(), "value": metrics[f"total_{k}"]} for k in ("revenue", "expense", "profit") if f"total_{k}" in metrics]
    if totals:
        charts.append(_chart("fin_totals", "Financial totals", "bar", totals, "metric", [("value", "Total")]))
    return {"result": metrics, "charts": charts}


def financial_trends(df: pd.DataFrame, columns: list[str] | None = None, roles: dict | None = None) -> ToolOutput:
    f, r = _financial_frame(df, roles)
    value_cols = [c for c in ("revenue", "expense", "profit") if c in f]
    if "date" not in f or not value_cols:
        return {"result": {"available": False,
                           "reason": "Financial trends require a date column and at least one revenue/expense/profit column."},
                "charts": []}
    d = f.dropna(subset=["date"]).set_index("date").sort_index()
    freq, unit = _pick_freq(d.index.to_series())
    g = d[value_cols].resample(freq).sum().iloc[-36:]
    if "revenue" in g and "profit" in g:
        g["margin_pct"] = np.where(g["revenue"] != 0, g["profit"] / g["revenue"] * 100, np.nan)
    periods = []
    for idx, row in g.iterrows():
        periods.append({"period": _period_label(idx, unit), **{c: row[c] for c in g.columns}})
    changes = {}
    for c in value_cols:
        s = g[c]
        if len(s) >= 2:
            changes[c] = {
                "first": float(s.iloc[0]), "last": float(s.iloc[-1]),
                "change_pct_first_to_last": _pct(s.iloc[0], s.iloc[-1]),
                "last_period_change_pct": _pct(s.iloc[-2], s.iloc[-1]),
                "best_period": _period_label(s.idxmax(), unit), "best_value": float(s.max()),
                "worst_period": _period_label(s.idxmin(), unit), "worst_value": float(s.min()),
            }
    charts = [_chart("fin_trend", f"{unit.title()}ly financial performance", "line", periods, "period",
                     [(c, c.title()) for c in value_cols])]
    if "margin_pct" in g:
        charts.append(_chart("margin_trend", "Profit margin % by period", "line",
                             [{"period": p["period"], "margin_pct": p.get("margin_pct")} for p in periods],
                             "period", [("margin_pct", "Margin %")]))
    return {"result": {"granularity": unit, "periods": periods[-12:], "changes": changes}, "charts": charts}


def financial_anomalies(df: pd.DataFrame, columns: list[str] | None = None, roles: dict | None = None) -> ToolOutput:
    f, r = _financial_frame(df, roles)
    value_cols = [c for c in ("revenue", "expense", "profit") if c in f]
    if not value_cols:
        return {"result": {"available": False, "reason": "No financial columns identified."}, "charts": []}
    anomalies = []
    if "date" in f:
        d = f.dropna(subset=["date"]).set_index("date").sort_index()
        freq, unit = _pick_freq(d.index.to_series())
        g = d[value_cols].resample(freq).sum()
        for c in value_cols:
            s = g[c]
            if len(s) < 4 or s.std() == 0:
                continue
            z = (s - s.mean()) / s.std()
            for idx, zv in z[abs(z) >= 2].items():
                anomalies.append({"metric": c, "period": _period_label(idx, unit), "value": float(s[idx]),
                                  "z_score": round(float(zv), 2), "type": "spike" if zv > 0 else "drop"})
            pct = s.pct_change().replace([np.inf, -np.inf], np.nan).dropna()
            for idx, pv in pct[abs(pct) >= 0.5].items():
                anomalies.append({"metric": c, "period": _period_label(idx, unit),
                                  "period_change_pct": round(float(pv) * 100, 2), "type": "sharp_change"})
    record_level = {}
    for c in value_cols:
        s = f[c].dropna()
        if len(s) >= 8 and s.std() > 0:
            z = (s - s.mean()) / s.std()
            record_level[c] = {"records_beyond_3_std": int((abs(z) > 3).sum())}
    if "profit" in f:
        record_level["negative_profit_records"] = int((f["profit"] < 0).sum())
    return {"result": {"period_anomalies": anomalies[:20], "record_level": record_level}, "charts": []}


def segment_performance(df: pd.DataFrame, columns: list[str] | None = None, roles: dict | None = None) -> ToolOutput:
    f, r = _financial_frame(df, roles)
    metric = next((c for c in ("revenue", "profit", "expense") if c in f), None)
    if not metric:
        return {"result": {"available": False, "reason": "No financial metric to segment."}, "charts": []}
    seg_cols = [c for c in _cols_of(df, "categorical", columns) if 2 <= df[c].nunique() <= 50][:3]
    if not seg_cols:
        return {"result": {"available": False, "reason": "No suitable categorical segment columns."}, "charts": []}
    segments, charts = [], []
    for c in seg_cols:
        grp = f.assign(_seg=df[c].astype(str)).groupby("_seg")
        agg = grp[[m for m in ("revenue", "expense", "profit") if m in f]].sum().sort_values(metric, ascending=False)
        total = agg[metric].sum()
        rows = []
        for seg, row in agg.head(MAX_CATEGORIES).iterrows():
            entry = {"segment": seg, **{k: float(v) for k, v in row.items()}}
            entry["share_pct"] = round(float(row[metric] / total * 100), 2) if total else None
            if "profit" in row and "revenue" in row and row["revenue"]:
                entry["margin_pct"] = round(float(row["profit"] / row["revenue"] * 100), 2)
            rows.append(entry)
        segments.append({"column": c, "metric": metric, "top_segments": rows,
                         "bottom_segment": {"segment": agg.index[-1], metric: float(agg[metric].iloc[-1])}})
        if len(charts) < 2:
            charts.append(_chart(f"seg_{c}", f"{metric.title()} by {c}", "bar", rows, "segment", [(metric, metric.title())]))
    return {"result": {"segments": segments}, "charts": charts}


# --------------------------------------------------------------------------- registries
DATA_ANALYST_TOOLS: dict[str, Callable[..., ToolOutput]] = {
    "profile_dataset": profile_dataset,
    "missing_values": missing_values,
    "duplicates": duplicates,
    "numeric_summary": numeric_summary,
    "categorical_distributions": categorical_distributions,
    "outlier_detection": outlier_detection,
    "trend_analysis": trend_analysis,
}

FINANCIAL_TOOLS: dict[str, Callable[..., ToolOutput]] = {
    "financial_metrics": financial_metrics,
    "financial_trends": financial_trends,
    "financial_anomalies": financial_anomalies,
    "segment_performance": segment_performance,
}

AGENT_TOOLS = {"data_analyst": DATA_ANALYST_TOOLS, "financial_analyst": FINANCIAL_TOOLS}


def run_tools(agent: str, df: pd.DataFrame, tool_names: list[str], columns: list[str] | None = None,
              roles: dict | None = None) -> dict:
    registry = AGENT_TOOLS[agent]
    selected = [t for t in tool_names if t in registry] or list(registry)
    results, charts, errors = {}, [], {}
    for name in selected:
        fn = registry[name]
        try:
            out = fn(df, columns, roles) if agent == "financial_analyst" else fn(df, columns)
            results[name] = to_jsonable(out["result"])
            charts.extend(out["charts"])
        except Exception as exc:  # a failing tool must not kill the agent
            errors[name] = f"{type(exc).__name__}: {exc}"
    return {"tools_run": selected, "results": results, "charts": to_jsonable(charts), "errors": errors}
