"""Generate synthetic sample CSVs for testing BizIntel AI (clearly synthetic data)."""
from pathlib import Path

import numpy as np
import pandas as pd

rng = np.random.default_rng(42)
out = Path(__file__).parent

# Sales dataset
n = 1500
dates = pd.to_datetime("2025-01-01") + pd.to_timedelta(rng.integers(0, 365, n), unit="D")
region = rng.choice(["North", "South", "East", "West"], n, p=[0.35, 0.25, 0.25, 0.15])
category = rng.choice(["Electronics", "Furniture", "Office Supplies", "Software"], n)
qty = rng.integers(1, 20, n)
price = np.round(rng.choice([25, 60, 120, 300, 850], n) * rng.uniform(0.9, 1.1, n), 2)
season = 1 + 0.3 * np.sin((dates.month.values - 3) / 12 * 2 * np.pi)
revenue = np.round(qty * price * season, 2)
cost = np.round(revenue * rng.uniform(0.55, 0.85, n), 2)
sales = pd.DataFrame({"order_id": np.arange(10001, 10001 + n), "order_date": dates.strftime("%Y-%m-%d"),
                      "region": region, "product_category": category, "quantity": qty, "unit_price": price,
                      "revenue": revenue, "cost": cost})
sales.loc[rng.choice(n, 30, replace=False), "region"] = np.nan
sales.loc[rng.choice(n, 5, replace=False), "revenue"] = sales["revenue"].max() * 4
sales = pd.concat([sales, sales.sample(12, random_state=1)]).sort_values("order_date")
sales.to_csv(out / "sales_2025.csv", index=False)

# Customer dataset (no financial columns)
m = 800
customers = pd.DataFrame({
    "customer_id": np.arange(1, m + 1),
    "signup_date": (pd.to_datetime("2024-01-01") + pd.to_timedelta(rng.integers(0, 600, m), unit="D")).strftime("%Y-%m-%d"),
    "segment": rng.choice(["Consumer", "SMB", "Enterprise"], m, p=[0.6, 0.3, 0.1]),
    "country": rng.choice(["US", "UK", "Germany", "India", "Brazil"], m),
    "age": rng.integers(18, 75, m),
    "tenure_months": rng.integers(0, 36, m),
    "support_tickets": rng.poisson(2, m),
    "satisfaction_score": np.clip(np.round(rng.normal(7.2, 1.6, m), 1), 1, 10),
    "churned": rng.choice(["Yes", "No"], m, p=[0.18, 0.82]),
})
customers.loc[rng.choice(m, 60, replace=False), "satisfaction_score"] = np.nan
customers.to_csv(out / "customers.csv", index=False)

# Expense ledger
k = 600
expenses = pd.DataFrame({
    "expense_date": (pd.to_datetime("2025-01-01") + pd.to_timedelta(rng.integers(0, 330, k), unit="D")).strftime("%Y-%m-%d"),
    "department": rng.choice(["Engineering", "Marketing", "Sales", "Operations", "HR"], k),
    "expense_category": rng.choice(["Travel", "Software", "Payroll", "Equipment", "Advertising"], k),
    "vendor": rng.choice([f"Vendor {i}" for i in range(1, 16)], k),
    "expense_amount": np.round(rng.lognormal(6.5, 0.9, k), 2),
})
expenses.to_csv(out / "expenses_2025.csv", index=False)
print("written")
