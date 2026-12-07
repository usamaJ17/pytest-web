import pytest
from shop import PRICES, simulate_latency


def search(query: str) -> list[str]:
    simulate_latency(0.6)
    return [sku for sku in PRICES if query.lower() in sku]


@pytest.mark.smoke
def test_search_finds_products():
    assert search("hood") == ["hoodie"]


def test_search_is_case_insensitive():
    assert search("MUG") == ["mug"]


def test_search_with_no_results():
    assert search("laptop") == []


@pytest.mark.skip(reason="voice search is behind a feature flag")
def test_voice_search():
    pass
