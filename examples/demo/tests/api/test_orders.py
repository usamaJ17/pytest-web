import pytest


@pytest.mark.parametrize(
    "status,expected_next",
    [
        ("pending", "paid"),
        ("paid", "shipped"),
        ("shipped", "delivered"),
        ("delivered", None),
        ("cancelled", None),
    ],
)
def test_order_status_flow(api, status, expected_next):
    assert api.next_status(status) == expected_next


@pytest.mark.slow
def test_bulk_order_export(api):
    # Prints a few thousand lines — a good way to see the output log cope
    rows = api.export_orders(3000)
    assert len(rows) == 3000, "every order should be exported"
