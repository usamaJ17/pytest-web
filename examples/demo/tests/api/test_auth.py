import pytest


@pytest.mark.smoke
def test_login_with_valid_credentials(api):
    assert api.login("alice@example.com", "correct-horse") == "token-alice"


def test_login_rejects_wrong_password(api):
    assert api.login("alice@example.com", "wrong") is None


def test_token_refresh(api, api_token):
    # Skipped until API_TOKEN is set in the UI's env vars
    assert api_token.startswith("demo-")


@pytest.mark.slow
def test_lockout_after_five_failed_attempts(api):
    for _ in range(5):
        assert api.login("bob@example.com", "guess") is None
    with pytest.raises(PermissionError, match="too many attempts"):
        api.login("bob@example.com", "battery-staple")
