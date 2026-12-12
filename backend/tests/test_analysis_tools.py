from pathlib import Path

import pandas as pd
import pytest

from app.services import analysis_tools as T
from app.services.csv_service import CSVValidationError, extract_metadata, parse_csv

SAMPLES = Path(__file__).resolve().parents[2] / "docs" / "sample_data"


def load(name: str) -> pd.DataFrame:
    return parse_csv(name, (SAMPLES / name).read_bytes())


def test_parse_detects_types():
    df = load("sales_2025.csv")
    meta = extract_metadata(df)
    kinds = {c["name"]: c["kind"] for c in meta["columns"]}
    assert kinds["order_date"] == "date"
    assert kinds["revenue"] == "numeric"
    assert kinds["region"] == "categorical"
    assert meta["row_count"] == len(df)


def test_rejects_non_csv_and_empty():
    with pytest.raises(CSVValidationError):
        parse_csv("x.txt", b"a,b\n1,2")
    with pytest.raises(CSVValidationError):
        parse_csv("x.csv", b"")


def test_currency_strings_become_numeric():
    df = parse_csv("m.csv", b'item,price\na,"$1,200.50"\nb,$300\n')
    assert df["price"].sum() == pytest.approx(1500.5)


def test_missing_and_duplicates():
    df = load("sales_2025.csv")
    mv = T.missing_values(df)["result"]
    assert mv["total_missing_cells"] == int(df.isna().sum().sum())
    assert T.duplicates(df)["result"]["duplicate_rows"] == int(df.duplicated().sum()) > 0


def test_outliers_and_trend():
    df = load("sales_2025.csv")
    out = T.outlier_detection(df, ["revenue"])["result"]
    assert out["columns"] and out["columns"][0]["column"] == "revenue"
    tr = T.trend_analysis(df)
    assert tr["result"]["granularity"] == "month"
    assert tr["charts"][0]["type"] == "line"


def test_financial_metrics_match_pandas():
    df = load("sales_2025.csv")
    m = T.financial_metrics(df)["result"]
    assert m["total_revenue"] == pytest.approx(df["revenue"].sum(), rel=1e-9)
    assert m["total_expense"] == pytest.approx(df["cost"].sum(), rel=1e-9)
    expected_margin = (df["revenue"].sum() - df["cost"].sum()) / df["revenue"].sum() * 100
    assert m["profit_margin_pct"] == pytest.approx(expected_margin, abs=0.01)


def test_financial_metrics_report_missing_columns():
    df = load("customers.csv")
    m = T.financial_metrics(df)["result"]
    assert "total_revenue" not in m
    assert any("revenue" in s for s in m["cannot_calculate"])


def test_expense_ledger_with_supervisor_roles():
    df = load("expenses_2025.csv")
    m = T.financial_metrics(df, roles={"expense_column": "expense_amount"})["result"]
    assert m["total_expense"] == pytest.approx(df["expense_amount"].sum())
    assert "profit_margin_pct" not in m
    seg = T.segment_performance(df, ["department"], {"expense_column": "expense_amount"})["result"]
    assert seg["segments"][0]["metric"] == "expense"


def test_run_tools_ignores_unknown_tools():
    df = load("sales_2025.csv")
    out = T.run_tools("data_analyst", df, ["missing_values", "exec_python"])
    assert out["tools_run"] == ["missing_values"]
