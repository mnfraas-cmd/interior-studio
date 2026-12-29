"""Fase 8D browsertest: AI-ontwerper (voorstel → controle → nieuwe variant), vergrendeling,
Personal Shopper (alleen gecontroleerde producten) en assistent. TESTINFRASTRUCTUUR: het
taalmodel en de webshop zijn nagebootst; er gaat niets naar internet."""
import asyncio, json, os, re
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
BASE = os.environ.get("BASE", "http://localhost:4180")
OUT = Path(os.environ.get("OUT", "/tmp/f8d"))
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = HERE.parent / "testwoning_fase6_ingericht.istudio"
CHECKS = []

def check(name, ok, detail=""):
    CHECKS.append({"stap": name, "ok": bool(ok), "detail": str(detail)[:300]})
    print(("OK  " if ok else "FOUT") + " " + name + (" · " + str(detail)[:160] if detail else ""))

async def route_proxy(route):
    q = parse_qs(urlparse(route.request.url).query)
    target = unquote(q.get("url", [""])[0])
    if target.endswith("/products/testbank-rondo"):
        return await route.fulfill(status=200, body=(HERE / "testwinkel_pagina.html").read_text(), headers={"content-type": "text/html; charset=utf-8", "x-final-url": target})
    if target.endswith(".js") and "testbank-rondo" in target:
        return await route.fulfill(status=200, body=(HERE / "testwinkel_feed.json").read_text(), headers={"content-type": "application/json", "x-final-url": target})
    if re.search(r"\.(jpg|png|webp)", target):
        return await route.fulfill(status=200, body=(HERE / "testfoto_velvet.jpg").read_bytes(), headers={"content-type": "image/jpeg", "x-final-url": target})
    return await route.fulfill(status=404, body="niet gevonden")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await b.new_page(viewport={"width": 1440, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("**/__product-proxy?*", route_proxy)
        await pg.goto(BASE)
        await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name="AI-instellingen").click()
        await pg.get_by_test_id("provider-openai").locator("input[type=password]").fill("sk-test-1111")
        await pg.get_by_test_id("provider-openai").get_by_role("button", name="Opslaan").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="Modellen en kwaliteit").click()
        await pg.get_by_label("Dienst voor de assistent").select_option("openai")
        await pg.wait_for_timeout(800)
        await pg.get_by_label("Model voor de assistent").select_option("test-model")
        await pg.keyboard.press("Escape")
        await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg.wait_for_timeout(300)
        await pg.locator(".dialog input[type=file]").first.set_input_files(str(FIXTURE))
        await pg.wait_for_timeout(3000)

        # Bank vergrendelen voor AI.
        await pg.get_by_role("button", name="Inrichten", exact=True).click()
        await pg.wait_for_timeout(400)
        await pg.locator(".tree-item, li", has_text="Testbank Lino 3-zits").first.click()
        await pg.wait_for_timeout(400)
        await pg.get_by_test_id("ai-lock").locator("input").check()
        await pg.wait_for_timeout(300)

        # 1. Ontwerper.
        await pg.get_by_role("button", name="AI-hulp").click()
        await pg.get_by_test_id("designer-brief").fill("Maak een leeshoek bij het raam en een rustiger vloer.")
        await pg.get_by_test_id("designer-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("designer-proposal").wait_for(timeout=20000)
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=str(OUT / "d01_voorstel.png"))
        items = await pg.get_by_test_id("action-checks").locator("li").all_inner_texts()
        check("Ontwerper: 5 acties ontvangen en gecontroleerd", len(items) == 5, len(items))
        check("Ontwerper: dressoir in de draaicirkel van de deur geweigerd", "draaicirkel" in items[1], items[1])
        check("Ontwerper: muur verwijderen geweigerd", "geen muren" in items[4], items[4])
        check("Ontwerper: fauteuil verplaatsen en vloer wijzigen toegestaan", "Niet mogelijk" not in items[0] and "Niet mogelijk" not in items[3], items[0] + " | " + items[3])
        await pg.get_by_test_id("designer-approve").click()
        await pg.wait_for_timeout(1200)
        vname = await pg.locator("header, .topbar").first.inner_text()
        check("Goedgekeurd voorstel is een nieuwe variant", "AI: Leeshoek" in vname, vname[:120])
        pj = await pg.evaluate("""async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const tx = r.result.transaction('projects'); const g = tx.objectStore('projects').getAll(); g.onsuccess = () => res(g.result.map(p => p.data)); }; }); }""")
        await pg.wait_for_timeout(2500)
        pj = await pg.evaluate("""async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const tx = r.result.transaction('projects'); const g = tx.objectStore('projects').getAll(); g.onsuccess = () => res(g.result.map(p => p.data)); }; }); }""")
        proj = [x for x in pj if any(v["name"].startswith("AI:") for v in x.get("variants", []))]
        if proj:
            x = proj[0]
            act = next(v for v in x["variants"] if v["id"] == x["activeVariantId"])
            orig = next(v for v in x["variants"] if v["name"] == "Hoofdontwerp")
            f = {e["id"]: e for e in x["elements"]}
            of = {e["id"]: e for e in orig["design"]["elements"]}
            check("Nieuwe variant: fauteuil verplaatst, vloer is laminaat, bank (vergrendeld) en dressoir op hun plek", f["f-fauteuil"]["position"] == {"x": 5.3, "z": 3.2} and f["a-woon"]["finish"]["materialId"] == "mat-laminaat" and f["f-dressoir"]["position"] == of["f-dressoir"]["position"] and f["f-bank"]["position"] == of["f-bank"]["position"], act["name"])
            check("Origineel “Hoofdontwerp” ongewijzigd", of["f-fauteuil"]["position"] == {"x": 4.4, "z": 2} and of["a-woon"]["finish"]["materialId"] == "mat-pvc")
            check("Muur w-noord bestaat nog", "w-noord" in f)
        else:
            check("Project met AI-variant opgeslagen", False, [v["name"] for x in pj for v in x.get("variants", [])])
        await pg.screenshot(path=str(OUT / "d02_nieuwe_variant.png"))

        # 2. Vergrendelde bank: voorstel dat de bank verplaatst wordt geweigerd (assistent).
        # 3. Personal Shopper.
        await pg.get_by_role("button", name="AI-hulp").click()
        await pg.get_by_role("tab", name="Personal Shopper").click()
        await pg.get_by_test_id("shopper-query").fill("ronde bank bruin velvet")
        await pg.get_by_test_id("shopper-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("shopper-results").wait_for(timeout=20000)
        await pg.wait_for_timeout(800)
        cards = await pg.get_by_test_id("shopper-results").locator(".shop-card").all_inner_texts()
        check("Shopper: alleen het bestaande product getoond (1 van 2)", len(cards) == 1 and "Testbank Rondo" in cards[0], cards)
        await pg.get_by_role("button", name=re.compile("niet te controleren")).click()
        unv = await pg.get_by_test_id("shopper-unverified").inner_text()
        check("Shopper: niet-bestaande link apart gemeld", "niet bereikbaar" in unv or "geen productgegevens" in unv, unv)
        await pg.screenshot(path=str(OUT / "d03_shopper.png"))
        await pg.get_by_role("button", name="Controleren en toevoegen").click()
        await pg.wait_for_timeout(2500)
        studio = " ".join(await pg.locator(".dialog input").evaluate_all("els => els.map(e => e.value)"))
        check("Shopper → Product Studio opent met de link en haalt de gegevens op", "Testbank Rondo" in studio, studio[:120])
        await pg.screenshot(path=str(OUT / "d04_naar_studio.png"))
        await pg.keyboard.press("Escape")

        # 4. Assistent.
        await pg.get_by_role("button", name="AI-hulp").click()
        await pg.get_by_role("tab", name="Assistent").click()
        await pg.get_by_test_id("assistant-input").fill("Welke wandkleur past bij deze vloer?")
        await pg.keyboard.press("Enter")
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_text("Kies een warm wit").wait_for(timeout=20000)
        await pg.screenshot(path=str(OUT / "d05_assistent.png"))
        check("Assistent beantwoordt de vraag", True)
        check("Geen fouten in de pagina", not errs, errs)
        (OUT / "resultaat_8d.json").write_text(json.dumps({"checks": CHECKS, "errors": errs}, indent=2, ensure_ascii=False))
        await b.close()

asyncio.run(main())
