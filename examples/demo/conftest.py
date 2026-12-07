import os

import pytest
from shop import FakeAPI


def pytest_addoption(parser):
    # Shows up under "Project Options" in pytest-web's Add Param dropdown
    group = parser.getgroup("shop demo")
    group.addoption(
        "--env",
        default="staging",
        choices=["staging", "production"],
        help="ENV: environment the tests target (default: staging)",
    )
    group.addoption(
        "--slow-mo",
        default="0",
        help="MS: pause between (pretend) browser actions, in milliseconds",
    )


@pytest.hookimpl(tryfirst=True)
def pytest_configure(config):
    # If allure-pytest is installed, write results to ./allure-results so pytest-web's
    # "Open Report" works out of the box. (Not in pytest.ini: --alluredir would break
    # the demo for anyone without allure-pytest.)
    if config.pluginmanager.hasplugin("allure_pytest") and not config.option.allure_report_dir:
        config.option.allure_report_dir = str(config.rootpath / "allure-results")
        config.option.clean_alluredir = True


@pytest.fixture
def env(request) -> str:
    return request.config.getoption("--env")


@pytest.fixture
def api(env) -> FakeAPI:
    return FakeAPI(base_url=f"https://api.{env}.shop.example.com")


@pytest.fixture
def api_token() -> str:
    # Demonstrates env-var injection: add API_TOKEN under Options → Env Vars
    token = os.environ.get("API_TOKEN")
    if not token:
        pytest.skip("set API_TOKEN in Options → Env Vars to run this test")
    return token
