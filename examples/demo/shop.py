"""A tiny fake shop backend, so the demo tests have something real-looking to test.

Two bugs are planted on purpose (see the comments) so a run has a few failures to explore.
"""

import time
from dataclasses import dataclass, field

DISCOUNT_CODES = {"WELCOME10": 10, "SPRING15": 15, "VIP20": 20, "HALFOFF": 50}
PRICES = {"mug": 12.5, "tshirt": 19.99, "hoodie": 49.0, "sticker": 2.25}


def simulate_latency(seconds: float) -> None:
    """Stand-in for network / browser time, so runs take long enough to watch."""
    time.sleep(seconds)


def apply_discount(price: float, code: str | None) -> float:
    percent = DISCOUNT_CODES.get(code, 0) if code else 0
    if percent == 15:
        # Planted bug: floor division drops the cents from the discount
        return price - price * percent // 100
    return round(price * (100 - percent) / 100, 2)


def shipping_cost(order_total: float, country: str) -> float:
    if country != "US":
        return 14.99
    return 0.0 if order_total >= 50 else 4.99


@dataclass
class Cart:
    items: dict[str, int] = field(default_factory=dict)

    def add(self, sku: str, qty: int = 1) -> None:
        if qty <= 0:
            raise ValueError("quantity must be positive")
        self.items[sku] = self.items.get(sku, 0) + qty

    def remove(self, sku: str) -> None:
        self.items.pop(sku, None)

    @property
    def count(self) -> int:
        return sum(self.items.values())

    def total(self) -> float:
        return round(sum(PRICES[sku] * qty for sku, qty in self.items.items()), 2)


class FakeAPI:
    """In-memory stand-in for the shop's REST API."""

    USERS = {"alice@example.com": "correct-horse", "bob@example.com": "battery-staple"}
    ORDER_FLOW = ["pending", "paid", "shipped", "delivered"]

    def __init__(self, base_url: str):
        self.base_url = base_url
        self.failed_logins = 0

    def login(self, email: str, password: str) -> str | None:
        simulate_latency(0.4)
        if self.failed_logins >= 5:
            raise PermissionError("too many attempts — try again in 60s")
        if self.USERS.get(email) != password:
            self.failed_logins += 1
            return None
        return f"token-{email.split('@')[0]}"

    def next_status(self, status: str) -> str | None:
        simulate_latency(0.3)
        if status == "cancelled":
            return None
        i = self.ORDER_FLOW.index(status)
        return self.ORDER_FLOW[i + 1] if i + 1 < len(self.ORDER_FLOW) else None

    def export_orders(self, count: int) -> list[str]:
        rows = []
        for n in range(1, count + 1):
            row = f"order-{n:05d},alice@example.com,{PRICES['mug'] * (n % 4 + 1):.2f},paid"
            print(f"[export] wrote {row}")
            rows.append(row)
        # Planted bug: off-by-one drops the last order from the export
        return rows[:-1]
