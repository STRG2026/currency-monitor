"""Сквозная браузерная проверка с настоящим веб-сервисом Банка России."""
import os
from pathlib import Path
import socket
import subprocess
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
origin = f"http://127.0.0.1:{port}"
env = {**os.environ, "PORT": str(port), "HOST": "127.0.0.1"}
env.pop("CBR_URL", None)
server = subprocess.Popen(["node", "src/server.js"], cwd=root, env=env)
try:
    for _ in range(50):
        try:
            with urlopen(origin, timeout=1) as response:
                if response.status == 200:
                    break
        except OSError:
            time.sleep(.1)
    else:
        raise RuntimeError("Не удалось запустить прокси.")
    with sync_playwright() as p:
        options = {"headless": True, "args": ["--no-sandbox"]}
        if os.getenv("CHROMIUM_PATH"):
            options["executable_path"] = os.environ["CHROMIUM_PATH"]
        browser = p.chromium.launch(**options)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors, operations = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("request", lambda r: operations.append(r.headers.get("soapaction")) if r.method == "POST" and r.url.endswith("/soap") else None)
        page.goto(origin)
        expect(page.locator("#list-status")).to_contain_text("Получены официальные котировки", timeout=50000)
        assert page.locator("#currency-rows tr").count() > 10
        page.locator("#search").fill("Австралийский")
        expect(page.locator("#currency-rows tr")).to_have_count(1)
        page.get_by_role("button", name="Выбрать Австралийский доллар").click()
        expect(page.locator("#code")).to_have_value("R01010")
        expect(page.locator("#selected-name")).to_have_text("Австралийский доллар")
        page.locator("#history-submit").click()
        expect(page.locator("#history-status")).to_contain_text("Получено котировок", timeout=50000)
        expect(page.locator("#history-rows tr").first).to_contain_text("01.03.2023")
        expect(page.locator("#history-rows tr").last).to_contain_text("15.03.2023")
        expect(page.locator("#chart-svg")).to_be_visible()
        assert page.locator("#chart-svg path").count() == 2
        expect(page.locator("#diag-op")).to_have_text("getValute")
        expect(page.locator("#diag-status")).to_have_text("200")
        page.get_by_text("Исходный запрос XML", exact=True).click()
        expect(page.locator("#raw-request")).to_contain_text("getValute")
        page.get_by_text("Исходный ответ XML", exact=True).click()
        expect(page.locator("#raw-response")).to_contain_text("getValuteResult")
        page.get_by_text("Преобразованный JSON", exact=True).click()
        expect(page.locator("#raw-json")).to_contain_text("50.4031")
        page.locator("#search").fill("Неизвестнаявалюта")
        expect(page.locator("#currency-rows")).to_contain_text("Валюты не найдены.")
        page.locator("#search").fill("")
        for width in (320, 375, 768, 1024, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"Переполнение экрана {width}"
            for selector in ("#reload", "#code", "#history-submit", "#chart-svg"):
                expect(page.locator(selector)).to_be_visible()
        if os.getenv("SCREENSHOT_DIR"):
            target = Path(os.environ["SCREENSHOT_DIR"])
            target.mkdir(parents=True, exist_ok=True)
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(target / "desktop.png"))
            page.set_viewport_size({"width": 375, "height": 900})
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(target / "mobile.png"))
        page.locator("#from").fill("2023-03-20")
        page.locator("#history-submit").click()
        expect(page.locator("#history-status")).to_contain_text("корректный период")
        assert operations == ['"urn:currency-monitor/getValutes"', '"urn:currency-monitor/getValute"'], operations
        assert not errors, errors
        browser.close()
        print("Браузерная проверка с реальным ЦБ пройдена.")
finally:
    server.terminate()
    try:
        server.wait(timeout=5)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
