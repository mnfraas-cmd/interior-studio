"""Fase 8B browsertest: Material Studio (ander materiaal met AI-herkenning via de nagebootste
dienst), vloerwizard met lichtcorrectie en geschatte kaarten, behang van een (test)webshoplink.
TESTINFRASTRUCTUUR: de webshop en de AI-dienst zijn nagebootst; er gaat niets naar internet."""
import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
BASE = os.environ.get("BASE", "http://localhost:4180")
OUT = Path(os.environ.get("OUT", "/tmp/f8b"))
OUT.mkdir(parents=True, exist_ok=True)
errors = []

async def route_proxy(route):
    url = route.request.url
    from urllib.parse import urlparse, parse_qs, unquote
    q = parse_qs(urlparse(url).query)
    target = unquote(q.get("url", [""])[0])
    if target.endswith("/behang/ringen-0042"):
        return await route.fulfill(status=200, body=(HERE / "testwinkel_behang.html").read_text(), headers={"content-type": "text/html; charset=utf-8", "x-final-url": target})
    if target.endswith("/img/behang_scan.png"):
        return await route.fulfill(status=200, body=(HERE / "testbehang_patroon.png").read_bytes(), headers={"content-type": "image/png", "x-final-url": target})
    if target.endswith("/img/behang_sfeer.jpg"):
        return await route.fulfill(status=200, body=(HERE / "testfoto_velvet.jpg").read_bytes(), headers={"content-type": "image/jpeg", "x-final-url": target})
    return await route.fulfill(status=404, body="niet gevonden")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await b.new_page(viewport={"width": 1440, "height": 900})
        pg.on("pageerror", lambda e: errors.append(str(e)))
        await pg.route("**/__product-proxy?*", route_proxy)
        await pg.goto(BASE)
        await pg.wait_for_timeout(1500)
        # AI-sleutel en model instellen (nagebootste dienst).
        await pg.get_by_role("button", name="AI-instellingen").click()
        await pg.get_by_test_id("provider-openai").locator("input[type=password]").fill("sk-test-1111")
        await pg.get_by_test_id("provider-openai").get_by_role("button", name="Opslaan").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="Modellen en kwaliteit").click()
        await pg.get_by_label("Dienst voor de assistent").select_option("openai")
        await pg.wait_for_timeout(800)
        await pg.get_by_label("Model voor de assistent").select_option("test-model")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(300)

        # 1. Ander materiaal: fluweel.
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_test_id("open-material-studio").click()
        await pg.screenshot(path=str(OUT / "b01_launcher.png"))
        await pg.get_by_test_id("studio-other").click()
        await pg.get_by_label("Materiaalfoto kiezen").set_input_files(str(HERE / "testfoto_velvet.jpg"))
        await pg.wait_for_timeout(800)
        await pg.get_by_test_id("mstudio-ai").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("mstudio-ai-result").wait_for(timeout=15000)
        await pg.screenshot(path=str(OUT / "b02_ai.png"))
        await pg.get_by_test_id("mstudio-ai-apply").click()
        await pg.get_by_test_id("mstudio-next").click()
        assert await pg.get_by_label("Soort materiaal").input_value() == "velvet"
        # Maat zonder bron is NIET overgenomen: zelf invullen.
        assert await pg.get_by_label("Werkelijke breedte van het getoonde stuk in cm").input_value() == ""
        await pg.get_by_label("Werkelijke breedte van het getoonde stuk in cm").fill("30")
        await pg.get_by_test_id("mstudio-next").click()
        await pg.get_by_test_id("mstudio-maps").locator("img").first.wait_for(timeout=30000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / "b03_verwerken.png"))
        await pg.get_by_test_id("mstudio-next").click()
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=str(OUT / "b04_controleren.png"))
        await pg.get_by_test_id("mstudio-save").click()
        await pg.wait_for_timeout(800)

        # 2. Behang van een webshoplink.
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-wallpaper").click()
        await pg.get_by_test_id("wallpaper-link").fill("https://testwinkel.example/behang/ringen-0042")
        await pg.get_by_test_id("wallpaper-fetch").click()
        await pg.get_by_test_id("wallpaper-link-result").wait_for(timeout=15000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / "b05_behang_link.png"))
        await pg.get_by_role("button", name="Volgende").click()
        rw = await pg.get_by_label("Rolbreedte in cm").input_value()
        rep = await pg.get_by_label("Patroonrapport in cm").input_value()
        match = await pg.get_by_label("Aansluiting").input_value()
        assert (rw, rep, match) == ("52", "64", "offset"), (rw, rep, match)
        await pg.get_by_label("Hoe vaak herhaalt het patroon over de rolbreedte").select_option("1")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=str(OUT / "b06_behang_uitsnede.png"))
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=str(OUT / "b07_behang_controle.png"))
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(600)

        # 3. Vloer uit staal met lichtcorrectie en geschatte kaarten.
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-floor").click()
        await pg.get_by_label("Vloerstaal kiezen").set_input_files(str(HERE / "testfoto_houtstaal.jpg"))
        await pg.wait_for_timeout(1000)
        await pg.screenshot(path=str(OUT / "b08_vloer_staal.png"))
        await pg.get_by_role("button", name="Volgende").click()  # type (PVC)
        await pg.get_by_role("button", name="Volgende").click()  # maten
        await pg.get_by_label("Lengte plank in mm").fill("1220")
        await pg.get_by_label("Breedte plank in mm").fill("180")
        await pg.get_by_label("Werkelijke breedte van het staal op de foto in mm").fill("600")
        await pg.get_by_role("button", name="Volgende").click()  # patroon
        await pg.get_by_role("button", name="Volgende").click()  # controleren
        await pg.get_by_text("Belichting gelijktrekken").click()
        await pg.get_by_text("Reliëf, ruwheid en AO: geschat uit de foto").wait_for(timeout=30000)
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=str(OUT / "b09_vloer_controle.png"))
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(800)
        lib = await pg.evaluate("""async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const db = r.result; const names = Array.from(db.objectStoreNames); res(names); }; r.onerror = () => res([]); }); }""")
        print('stores', lib)
        result = {"pageerrors": errors}
        (OUT / "resultaat_8b.json").write_text(json.dumps(result, indent=2, ensure_ascii=False))
        await b.close()
    print(json.dumps(errors))

asyncio.run(main())
