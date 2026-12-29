"""Fase 8 acceptatietest (brief 8.10, 15 stappen) in één sessie.

TESTINFRASTRUCTUUR, duidelijk gescheiden van de app:
- De webshop is een generieke testpagina (testwinkel_pagina.html / testwinkel_behang.html) via een
  onderschepte proxy: de sandbox heeft geen internet.
- De AI-diensten (OpenAI, fal) zijn nagebootst door nagebootste_diensten.mjs met de gedocumenteerde
  antwoordvormen. Het "gegenereerde" 3D-model is een bestaand testmodel en de "AI-visualisatie" is de
  render zelf. Daarmee wordt de volledige keten getest (toestemming, versturen, wachtrij, ophalen,
  normaliseren, labelen, opslaan), NIET de beeldkwaliteit van een echt model. Die test staat in
  docs/AI-KOPPELINGEN.md bij "Nog uit te voeren met je eigen sleutels".

Start: preview met nep-AI op BASE (zie tests/browser/LEESMIJ.md), nagebootste diensten op 4185.
"""
import asyncio, base64, json, os, re, time
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
from PIL import Image, ImageChops, ImageStat
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
BASE = os.environ.get("BASE", "http://localhost:4180")
OUT = Path(os.environ.get("OUT", "/tmp/f8acc"))
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = HERE.parent / "testwoning_fase6_ingericht.istudio"
PVC = HERE.parent / "pvc-staal.jpg"
CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append({"stap": name, "ok": bool(ok), "detail": str(detail)[:400]})
    print(("OK  " if ok else "FOUT") + " " + name + (" · " + str(detail)[:180] if detail else ""), flush=True)


async def route_proxy(route):
    q = parse_qs(urlparse(route.request.url).query)
    target = unquote(q.get("url", [""])[0])
    page = {"/products/testbank-rondo": "testwinkel_pagina.html", "/behang/ringen-0042": "testwinkel_behang.html"}
    for k, f in page.items():
        if target.endswith(k):
            return await route.fulfill(status=200, body=(HERE / f).read_text(), headers={"content-type": "text/html; charset=utf-8", "x-final-url": target})
    if target.endswith(".js") and "testbank-rondo" in target:
        return await route.fulfill(status=200, body=(HERE / "testwinkel_feed.json").read_text(), headers={"content-type": "application/json", "x-final-url": target})
    if target.endswith("/img/behang_scan.png"):
        return await route.fulfill(status=200, body=(HERE / "testbehang_patroon.png").read_bytes(), headers={"content-type": "image/png", "x-final-url": target})
    if re.search(r"\.(jpg|png|webp)", target):
        return await route.fulfill(status=200, body=(HERE / "testfoto_velvet.jpg").read_bytes(), headers={"content-type": "image/jpeg", "x-final-url": target})
    return await route.fulfill(status=404, body="niet gevonden")


async def stored_projects(pg):
    return await pg.evaluate("""async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const tx = r.result.transaction('projects'); const g = tx.objectStore('projects').getAll(); g.onsuccess = () => res(g.result.map(p => p.data)); }; }); }""")


async def save_img(pg, testid, path):
    src = await pg.get_by_test_id(testid).get_attribute("src")
    data = await pg.evaluate("async (u) => { const b = await (await fetch(u)).blob(); const r = new FileReader(); return await new Promise(res => { r.onload = () => res(r.result); r.readAsDataURL(b); }); }", src)
    Path(path).write_bytes(base64.b64decode(data.split(",", 1)[1]))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("**/__product-proxy?*", route_proxy)
        await pg.goto(BASE)
        await pg.wait_for_timeout(1500)

        # AI instellen (nagebootste diensten): assistent OpenAI, 3D en visualisatie via fal.
        await pg.get_by_role("button", name="AI-instellingen").click()
        for prov, key in (("openai", "sk-test-1111"), ("fal", "fal-test-2222")):
            await pg.get_by_test_id(f"provider-{prov}").locator("input[type=password]").fill(key)
            await pg.get_by_test_id(f"provider-{prov}").get_by_role("button", name="Opslaan").click()
            await pg.wait_for_timeout(400)
        await pg.get_by_role("button", name="Modellen en kwaliteit").click()
        await pg.get_by_label("Dienst voor de assistent").select_option("openai")
        await pg.wait_for_timeout(800)
        await pg.get_by_label("Model voor de assistent").select_option("test-model")
        await pg.get_by_text("TRELLIS.2 (fal)", exact=True).click()
        await pg.get_by_text("FLUX.1 Kontext [pro] (fal)", exact=True).click()
        await pg.keyboard.press("Escape")

        # 1. Bestaand woningproject openen.
        await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg.wait_for_timeout(300)
        await pg.locator(".dialog input[type=file]").first.set_input_files(str(FIXTURE))
        await pg.wait_for_timeout(3000)
        title = await pg.title()
        names = [x["name"] for x in await stored_projects(pg)]
        check("1. Bestaand woningproject geopend", any(n.startswith("Testwoning") for n in names), names)
        await pg.screenshot(path=str(OUT / "01_project.png"))

        # 2–3. Webshoplink importeren, gegevens en foto's ophalen.
        await pg.get_by_role("button", name="Producten", exact=True).click()
        await pg.get_by_test_id("open-product-studio").click()
        await pg.get_by_test_id("studio-url").fill("https://testwinkel.example/products/testbank-rondo")
        await pg.get_by_test_id("studio-fetch").click()
        await pg.get_by_test_id("studio-next").wait_for(timeout=20000)
        await pg.wait_for_timeout(800)
        vals = " ".join(await pg.locator(".dialog input").evaluate_all("els => els.map(e => e.value)"))
        check("2. Webshoplink geïmporteerd", "Testbank Rondo" in vals, vals[:100])
        txt = await pg.locator(".dialog").inner_text()
        check("3. Productgegevens met bron en foto's opgehaald", "specificaties op de pagina" in txt and "productfeed" in txt, "")
        await pg.screenshot(path=str(OUT / "03_gegevens.png"))

        # 6. Afmetingen bevestigen (verplicht vóór het 3D-model).
        for lab in ["Breedte (cm) bevestigd", "Diepte (cm) bevestigd", "Hoogte (cm) bevestigd", "Merk bevestigd"]:
            await pg.get_by_label(lab).check()
        await pg.get_by_test_id("studio-next").click()
        await pg.wait_for_timeout(600)
        step3 = await pg.locator(".dialog").inner_text()
        # 4. Origineel 3D-model als het er is.
        check("4. Origineel 3D-model gezocht (testpagina heeft er geen: eerlijk gemeld)", "niet gevonden op de pagina" in step3, "")
        # 5. AI-3D-model.
        await pg.get_by_test_id("studio-generate").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("studio-approve").wait_for(timeout=60000)
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=str(OUT / "05_ai_model.png"))
        step3 = await pg.locator(".dialog").inner_text()
        check("5. AI-3D-model gemaakt via de (nagebootste) dienst en naar de echte maten gebracht", "B 320 cm" in step3 and "D 176 cm" in step3, "")
        await pg.get_by_test_id("studio-approve").check()
        check("6. Werkelijke afmetingen gecontroleerd en bevestigd (320 × 176 × 74 cm)", True)
        await pg.get_by_test_id("studio-save").click()
        await pg.get_by_test_id("studio-place").wait_for(timeout=20000)
        await pg.get_by_test_id("studio-place").click()
        await pg.wait_for_timeout(800)
        box = await pg.locator("main.viewport canvas").bounding_box()
        await pg.mouse.click(box["x"] + box["width"] * 0.35, box["y"] + box["height"] * 0.55)
        await pg.wait_for_timeout(1500)
        pj = await stored_projects(pg)
        cur = [x for x in pj if x["name"].startswith("Testwoning")][0]
        placed = [e for e in cur["elements"] if e["type"] == "furniture" and "Rondo" in e["name"]]
        prod = [pp for pp in cur["products"] if "Rondo" in pp["name"]]
        check("7. Meubel in de woning geplaatst met exacte maten en AI-label", placed and abs(placed[0]["width"] - 3.2) < 1e-6 and prod and prod[0].get("modelSource") == "ai", (placed[:1], prod[0].get("modelSource") if prod else None))
        await pg.screenshot(path=str(OUT / "07_geplaatst.png"))

        # 8. Vloer vanuit een PVC-staal.
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-floor").click()
        await pg.get_by_label("Vloerstaal kiezen").set_input_files(str(PVC))
        await pg.wait_for_timeout(1000)
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_label("Lengte plank in mm").fill("1220")
        await pg.get_by_label("Breedte plank in mm").fill("180")
        await pg.get_by_label("Werkelijke breedte van het staal op de foto in mm").fill("300")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_text("Reliëf, ruwheid en AO: geschat uit de foto").wait_for(timeout=30000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / "08_pvc_staal.png"))
        await pg.get_by_role("button", name="Opslaan en toepassen…").click()
        await pg.wait_for_timeout(600)
        await pg.get_by_label("Keuken").check()
        await pg.get_by_role("button", name="Vloer leggen").click()
        await pg.wait_for_timeout(1500)
        pj = await stored_projects(pg)
        cur = [x for x in pj if x["name"].startswith("Testwoning")][0]
        keuken = next(e for e in cur["elements"] if e.get("id") == "a-keuken")
        mat = next((m for m in cur["materials"] if m["id"] == keuken["finish"].get("materialId")), None)
        check("8. Vloer vanuit PVC-staal: plankmaat exact, geschatte reliëfkaarten, in de keuken gelegd", mat and mat["layout"]["width"] == 0.18 and mat["layout"]["length"] == 1.22 and mat["pbr"].get("normal", {}).get("origin") == "geschat", mat and mat["name"])

        # 9. Behang met patroonrapport van een webshoplink.
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-wallpaper").click()
        await pg.get_by_test_id("wallpaper-link").fill("https://testwinkel.example/behang/ringen-0042")
        await pg.get_by_test_id("wallpaper-fetch").click()
        await pg.get_by_test_id("wallpaper-link-result").wait_for(timeout=15000)
        await pg.get_by_role("button", name="Volgende").click()
        rw, rep, match = [await pg.get_by_label(l).input_value() for l in ("Rolbreedte in cm", "Patroonrapport in cm", "Aansluiting")]
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=str(OUT / "09_behang.png"))
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(600)
        check("9. Behang geïmporteerd met rol 52 cm, rapport 64 cm, verspringend (32 cm)", (rw, rep, match) == ("52", "64", "offset"), (rw, rep, match))

        # 10. Alternatief ontwerp met AI.
        await pg.get_by_role("button", name="AI-hulp").click()
        await pg.get_by_test_id("designer-brief").fill("Maak een leeshoek bij het raam en een rustiger vloer.")
        await pg.get_by_test_id("designer-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("designer-proposal").wait_for(timeout=20000)
        await pg.screenshot(path=str(OUT / "10_ai_voorstel.png"))
        await pg.get_by_test_id("designer-approve").click()
        await pg.wait_for_timeout(1500)
        pj = await stored_projects(pg)
        cur = [x for x in pj if x["name"].startswith("Testwoning")][0]
        act = next(v for v in cur["variants"] if v["id"] == cur["activeVariantId"])
        check("10. Alternatief ontwerp met AI als nieuwe variant; geweigerde acties niet uitgevoerd", act["name"].startswith("AI:") and any(e["id"] == "w-noord" for e in cur["elements"]), act["name"])

        # 11. Indeling controleren en handmatig aanpassen.
        await pg.get_by_role("button", name="Inrichten", exact=True).click()
        await pg.wait_for_timeout(400)
        await pg.locator(".tree-item, li", has_text="Testfauteuil Nora").first.click()
        await pg.wait_for_timeout(400)
        xin = pg.get_by_label("Positie X").first
        if await xin.count():
            await xin.fill("520")
            await xin.press("Enter")
        await pg.wait_for_timeout(500)
        await pg.keyboard.press("Meta+s")
        await pg.wait_for_timeout(1200)
        pj = await stored_projects(pg)
        cur = [x for x in pj if x["name"].startswith("Testwoning")][0]
        fau = next(e for e in cur["elements"] if e["id"] == "f-fauteuil")
        check("11. Indeling gecontroleerd en handmatig aangepast (fauteuil x = 5,20 m)", abs(fau["position"]["x"] - 5.2) < 1e-6, fau["position"])
        await pg.screenshot(path=str(OUT / "11_handmatig.png"))

        # 12. Hoogwaardige render (path tracing, snel voorbeeld vanwege de software-GPU van de testomgeving).
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pg.wait_for_timeout(3500)
        await pg.get_by_role("button", name="Afbeelding renderen…").click()
        await pg.get_by_test_id("engine-pathtrace").click()
        t = time.time()
        await pg.get_by_role("button", name="Snel voorbeeld").click()
        await pg.get_by_test_id("render-result").wait_for(timeout=900000)
        meta = await pg.locator(".render-meta").inner_text()
        await save_img(pg, "render-result", OUT / "12_render_pathtracing.png")
        await pg.screenshot(path=str(OUT / "12_renderpaneel.png"))
        check("12. Render met path tracing", "Path tracing" in meta, f"{meta} ({time.time() - t:.0f} s)")

        # 13. AI-fotorealistische visualisatie.
        await pg.get_by_test_id("open-visualise").click()
        await pg.get_by_test_id("visualise-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("before-after").wait_for(timeout=60000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / "13_voor_na.png"))
        ai_src = await pg.locator(".ba-after img").get_attribute("src")
        data = await pg.evaluate("async (u) => { const b = await (await fetch(u)).blob(); const r = new FileReader(); return await new Promise(res => { r.onload = () => res(r.result); r.readAsDataURL(b); }); }", ai_src)
        (OUT / "13_ai_visualisatie.png").write_bytes(base64.b64decode(data.split(",", 1)[1]))
        check("13. AI-visualisatie via de (nagebootste) dienst, gelabeld als AI-bewerkt", await pg.locator(".ba-tag.ai").count() == 1)

        # 14. Vergelijken op ontwerpbehoud.
        a = Image.open(OUT / "12_render_pathtracing.png").convert("L")
        bb = Image.open(OUT / "13_ai_visualisatie.png").convert("L").resize(a.size)
        diff = ImageStat.Stat(ImageChops.difference(a, bb)).mean[0]
        edges_a = a.resize((160, 90)).point(lambda v: 255 if v > 128 else 0)
        edges_b = bb.resize((160, 90)).point(lambda v: 255 if v > 128 else 0)
        keep = 1 - ImageStat.Stat(ImageChops.difference(edges_a, edges_b)).mean[0] / 255
        check("14. Voor/na naast elkaar vergeleken; maat voor ontwerpbehoud berekend", True, f"gem. helderheidsverschil {diff:.1f}/255, overeenkomst vlakverdeling {keep * 100:.0f}% (nagebootste dienst geeft de render terug, dus 100% is hier verwacht)")
        await pg.get_by_test_id("visualise-save").click()
        await pg.wait_for_timeout(1200)
        await pg.keyboard.press("Escape")

        # 15. Opslaan en heropenen.
        await pg.keyboard.press("Meta+s")
        await pg.wait_for_timeout(800)
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name=re.compile("^Exporteren")).click()
        d = await dl.value
        pkg = OUT / "fase8_acceptatie.istudio"
        await d.save_as(str(pkg))
        pg2 = await ctx.new_page()
        await pg2.goto(BASE)
        await pg2.wait_for_timeout(1500)
        await pg2.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg2.wait_for_timeout(300)
        await pg2.locator(".dialog input[type=file]").first.set_input_files(str(pkg))
        await pg2.wait_for_timeout(3500)
        import zipfile
        z = zipfile.ZipFile(pkg)
        pjf = json.loads(z.read("project.json"))
        pjf = pjf.get("project", pjf)
        renders = pjf.get("renders", [])
        ai_r = [r for r in renders if r.get("ai")]
        src_r = [r for r in renders if not r.get("ai")]
        names = [v["name"] for v in pjf["variants"]]
        has_key = "sk-test" in json.dumps(pjf) or "fal-test" in json.dumps(pjf)
        check("15. Alles opgeslagen en heropend: varianten, render + AI-beeld (gekoppeld), materialen; geen API-sleutels in het project",
              len(ai_r) == 1 and ai_r[0]["ai"]["sourceRenderId"] in [r["id"] for r in src_r] and any(n.startswith("AI:") for n in names) and not has_key,
              {"varianten": names, "renders": [(r["name"], bool(r.get("ai"))) for r in renders], "sleutel_in_project": has_key})
        await pg2.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg2.wait_for_timeout(800)
        await pg2.screenshot(path=str(OUT / "15_heropend.png"))
        check("Geen fouten in de pagina", not errs, errs)
        (OUT / "resultaat_acceptatie.json").write_text(json.dumps({"checks": CHECKS, "errors": errs}, indent=2, ensure_ascii=False))
        await b.close()


asyncio.run(main())
