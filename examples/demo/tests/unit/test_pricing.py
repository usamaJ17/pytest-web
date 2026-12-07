import pytest
from shop import apply_discount, shipping_cost


@pytest.mark.smoke
@pytest.mark.parametrize(
    "code,expected",
    [
        (None, 100.0),
        ("WELCOME10", 90.0),
        ("SPRING15", 85.0),
        ("VIP20", 80.0),
        ("HALFOFF", 50.0),
        ("EXPIRED", 100.0),
    ],
)
def test_discount_on_round_price(code, expected):
    assert apply_discount(100.0, code) == expected


@pytest.mark.parametrize("price,expected", [(100.0, 85.0), (40.0, 34.0), (19.99, 16.99)])
def test_spring_sale_keeps_cents(price, expected):
    assert apply_discount(price, "SPRING15") == expected


@pytest.mark.parametrize(
    "total,country,expected",
    [
        (20.0, "US", 4.99),
        (50.0, "US", 0.0),
        (80.0, "US", 0.0),
        (80.0, "DE", 14.99),
    ],
)
def test_shipping_cost(total, country, expected):
    assert shipping_cost(total, country) == expected
