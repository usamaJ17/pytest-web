import pytest
from shop import simulate_latency

# Pretend page-load time per browser, so the run is long enough to watch
LOAD_TIME = {"chrome": 1.2, "firefox": 1.6, "safari": 2.0}


@pytest.mark.parametrize("env", ["staging", "production"])
@pytest.mark.parametrize("browser", ["chrome", "firefox", "safari"])
def test_checkout_flow(browser, env):
    simulate_latency(LOAD_TIME[browser])
    pay_button_visible = not (browser == "safari" and env == "production")
    assert pay_button_visible, f"Pay button hidden on {browser}/{env}"


def test_guest_checkout_requires_email():
    simulate_latency(0.8)
    form = {"email": "", "card": "4242 4242 4242 4242"}
    errors = [name for name, value in form.items() if not value]
    assert errors == ["email"]
