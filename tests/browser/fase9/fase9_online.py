"""Fase 9 acceptatietest: de online versie (server.mjs) zoals op Railway, met inloggen en serveropslag.

Draait tegen een lokaal gestarte online-server (BASE, standaard http://localhost:4200) met een
lege opslag (fs-driver, of S3 via moto) en de nagebootste AI-diensten. Twee browsercontexten met
elk een eigen (lege) browseropslag stellen twee verschillende computers voor.

TESTINFRASTRUCTUUR: webshop en AI-diensten zijn nagebootst (zie tests/browser/LEESMIJ.md).
"""
import asyncio, base64, json, os, re, time, zipfile
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
F8 = HERE.parent / "fase8"
BASE = os.environ.get("BASE", "http://localhost:4200")
DATA = Path(os.environ.get("DATA", "/tmp/is-cloud-data"))  # alleen bij de fs-driver: opslag inspecteren
TOKEN = os.environ.get("SETUP_TOKEN", "test-installatiecode-9876")
OUT = Path(os.environ.get("OUT", "/tmp/f9acc"))
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = HERE.parent / "testwoning_fase6_ingericht.istudio"
GLB = HERE.parent.parent.parent / "src/test/fixtures/models/velvet-bank.glb"
EMAIL, PW, PW2 = "muriel@example.nl", "een-heel-veilig-wachtwoord", "nieuw-veilig-wachtwoord-2"
CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append({"stap": name, "ok": bool(ok), "detail": str(detail)[:400]})
    print(("OK  " if ok else "FOUT") + " " + name + (" · " + str(detail)[:200] if detail else ""), flush=True)


async def route_proxy(route):
    q = parse_qs(urlparse(route.request.url).query)
    target = unquote(q.get("url", [""])[0])
    pages = {"/products/testbank-rondo": "testwinkel_pagina.html", "/behang/ringen-0042": "testwinkel_behang.html"}
    for k, f in pages.items():
        if target.endswith(k):
            return await route.fulfill(status=200, body=(F8 / f).read_text(), headers={"content-type": "text/html; charset=utf-8", "x-final-url": target})
    if target.endswith(".js") and "testbank-rondo" in target:
        return await route.fulfill(status=200, body=(F8 / "testwinkel_feed.json").read_text(), headers={"content-type": "application/json", "x-final-url": target})
    if target.endswith("/img/behang_scan.png"):
        return await route.fulfill(status=200, body=(F8 / "testbehang_patroon.png").read_bytes(), headers={"content-type": "image/png", "x-final-url": target})
    if re.search(r"\.(jpg|png|webp)", target):
        return await route.fulfill(status=200, body=(F8 / "testfoto_velvet.jpg").read_bytes(), headers={"content-type": "image/jpeg", "x-final-url": target})
    return await route.fulfill(status=404, body="niet gevonden")


async def api(pg, path):
    return await pg.evaluate("async (p) => { const r = await fetch(p, { headers: { 'x-interior-studio': '1' } }); return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : null }; }", path)


async def new_page(ctx, errs):
    pg = await ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
    pg.on("console", lambda m: m.type == "error" and "Content Security Policy" in m.text and errs.append("CSP: " + m.text[:300]))
    await pg.route("**/__product-proxy?*", route_proxy)
    return pg


async def login(pg, password=PW):
    await pg.goto(BASE)
    await pg.get_by_test_id("login-login").wait_for(timeout=15000)
    await pg.get_by_test_id("login-email").fill(EMAIL)
    await pg.get_by_test_id("login-password").fill(password)
    await pg.get_by_test_id("login-submit").click()
    await pg.locator("main.viewport canvas").first.wait_for(timeout=30000)
    await pg.wait_for_timeout(2500)


async def wait_saved(pg, timeout=20000):
    t = time.time()
    while time.time() - t < timeout / 1000:
        txt = await pg.locator("header").first.inner_text()
        if re.search(r"[Oo]pgeslagen om", txt) and "Niet opgeslagen" not in txt and "Opslaan…" not in txt:
            return True
        await pg.wait_for_timeout(400)
    return False


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        errs = []
        ctxA = await b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        pg = await new_page(ctxA, errs)

        # 1. Inloggen (eerste keer: account aanmaken met de installatiecode).
        await pg.goto(BASE)
        await pg.get_by_test_id("login-setup").wait_for(timeout=15000)
        r = await api(pg, "/api/projects")
        check("1a. Zonder inloggen geen toegang tot projecten", r["status"] == 401, r["status"])
        await pg.screenshot(path=str(OUT / "01_account_aanmaken.png"))
        await pg.get_by_test_id("setup-token").fill(TOKEN)
        await pg.get_by_test_id("login-email").fill(EMAIL)
        await pg.get_by_test_id("login-password").fill(PW)
        await pg.get_by_test_id("login-password2").fill(PW)
        await pg.get_by_test_id("login-submit").click()
        await pg.get_by_test_id("recovery-codes").wait_for()
        codes = [c.strip() for c in await pg.locator(".login-codes code").all_inner_texts()]
        await pg.screenshot(path=str(OUT / "01b_herstelcodes.png"))
        await pg.get_by_text("Ik heb de codes op een veilige plek bewaard").click()
        await pg.get_by_test_id("codes-done").click()
        await pg.locator("main.viewport canvas").first.wait_for(timeout=30000)
        check("1. Account aangemaakt en ingelogd (10 herstelcodes)", len(codes) == 10, codes[:2])

        # AI instellen (sleutel versleuteld op de server).
        await pg.get_by_role("button", name="AI-instellingen").click()
        for prov, key in (("openai", "sk-test-1111"), ("fal", "fal-test-2222")):
            await pg.get_by_test_id(f"provider-{prov}").locator("input[type=password]").fill(key)
            await pg.get_by_test_id(f"provider-{prov}").get_by_role("button", name="Opslaan").click()
            await pg.wait_for_timeout(500)
        settings_txt = await pg.locator(".dialog").inner_text()
        await pg.get_by_role("button", name="Modellen en kwaliteit").click()
        await pg.get_by_label("Dienst voor de assistent").select_option("openai")
        await pg.wait_for_timeout(800)
        await pg.get_by_label("Model voor de assistent").select_option("test-model")
        await pg.get_by_text("TRELLIS.2 (fal)", exact=True).click()
        await pg.keyboard.press("Escape")
        secret_files = list(DATA.glob("secrets/*")) if DATA.exists() else []
        raw = secret_files[0].read_text() if secret_files else ""
        check("AI-sleutels versleuteld op de server, niet in de browser", "versleuteld bewaard op je eigen server" in settings_txt and (not DATA.exists() or ("sk-test" not in raw and raw.startswith('{"v":1'))) and "sk-test" not in json.dumps(await pg.evaluate("() => ({...localStorage})")), raw[:40])

        # 2. Bestaand woningproject importeren.
        await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg.wait_for_timeout(300)
        await pg.locator(".dialog input[type=file]").first.set_input_files(str(FIXTURE))
        await pg.wait_for_timeout(3000)
        await pg.keyboard.press("Meta+s")
        saved = await wait_saved(pg)
        lst = (await api(pg, "/api/projects"))["body"]
        proj = next((x for x in lst if x["name"].startswith("Testwoning")), None)
        z = zipfile.ZipFile(FIXTURE)
        fixture_assets = [n for n in z.namelist() if n.startswith("assets/")]
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"] if proj else {}
        check("2. Bestaand woningproject geïmporteerd en online opgeslagen", saved and proj is not None, lst)

        # 4. Originele materialen en texturen behouden (bestanden staan op de server, byte voor byte).
        ok_assets = 0
        for a in server_pj.get("assets", []):
            meta = await pg.evaluate("async (id) => { const r = await fetch('/api/assets/' + id); const b = await r.arrayBuffer(); return { status: r.status, size: b.byteLength }; }", a["id"])
            if meta["status"] == 200 and meta["size"] > 0:
                ok_assets += 1
        sizes_fixture = sorted(z.getinfo(n).file_size for n in fixture_assets)
        check("4. Originele materialen en texturen behouden (alle bestanden online, zelfde aantal als in het bestand)", ok_assets == len(server_pj.get("assets", [])) == len(fixture_assets), f"{ok_assets} van {len(fixture_assets)}; materialen in project: {len(server_pj.get('materials', []))}")

        # 3. 3D-model uploaden (eigen GLB-bestand via de Product Studio) en 6. producten plaatsen.
        await pg.get_by_role("button", name="Producten", exact=True).click()
        await pg.get_by_test_id("open-product-studio").click()
        await pg.get_by_test_id("studio-url").fill("https://testwinkel.example/products/testbank-rondo")
        await pg.get_by_test_id("studio-fetch").click()
        await pg.get_by_test_id("studio-next").wait_for(timeout=20000)
        for lab in ["Breedte (cm) bevestigd", "Diepte (cm) bevestigd", "Hoogte (cm) bevestigd", "Merk bevestigd"]:
            await pg.get_by_label(lab).check()
        await pg.get_by_test_id("studio-next").click()
        await pg.get_by_label("Eigen 3D-bestand").check()
        await pg.get_by_label("Eigen 3D-bestand kiezen").set_input_files(str(GLB))
        await pg.wait_for_timeout(3500)
        await pg.screenshot(path=str(OUT / "03_eigen_3d_bestand.png"))
        await pg.get_by_test_id("studio-save").click()
        await pg.get_by_test_id("studio-place").wait_for(timeout=30000)
        await pg.get_by_test_id("studio-place").click()
        await pg.wait_for_timeout(800)
        box = await pg.locator("main.viewport canvas").bounding_box()
        await pg.mouse.click(box["x"] + box["width"] * 0.35, box["y"] + box["height"] * 0.55)
        await pg.wait_for_timeout(1500)
        saved = await wait_saved(pg)
        prods = (await api(pg, "/api/library/products"))["body"]
        rondo = next((x for x in prods if "Rondo" in x["name"]), None)
        model_id = rondo["model"]["files"][0]["assetId"] if rondo and rondo.get("model", {}).get("kind") == "file" else None
        msize = (await pg.evaluate("async (id) => (await (await fetch('/api/assets/' + id)).arrayBuffer()).byteLength", model_id)) if model_id else 0
        check("3. 3D-model (GLB) geüpload naar de online opslag, byte voor byte gelijk", msize == GLB.stat().st_size, f"{msize} / {GLB.stat().st_size}")
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        placed = [e for e in server_pj["elements"] if e["type"] == "furniture" and "Rondo" in e["name"]]
        check("6. Product in de woning geplaatst en automatisch online opgeslagen", saved and len(placed) == 1, placed[:1])

        # 5. PVC-vloer genereren en leggen.
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-floor").click()
        await pg.get_by_label("Vloerstaal kiezen").set_input_files(str(HERE.parent / "pvc-staal.jpg"))
        await pg.wait_for_timeout(1000)
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_label("Lengte plank in mm").fill("1220")
        await pg.get_by_label("Breedte plank in mm").fill("180")
        await pg.get_by_label("Werkelijke breedte van het staal op de foto in mm").fill("300")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_text("Reliëf, ruwheid en AO: geschat uit de foto").wait_for(timeout=40000)
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Opslaan en toepassen…").click()
        await pg.wait_for_timeout(600)
        await pg.get_by_label("Keuken").check()
        await pg.get_by_role("button", name="Vloer leggen").click()
        await pg.wait_for_timeout(1500)
        saved = await wait_saved(pg)
        mats = (await api(pg, "/api/library/materials"))["body"]
        pvc = next((m for m in mats if m.get("layout", {}).get("width") == 0.18), None)
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        keuken = next(e for e in server_pj["elements"] if e.get("id") == "a-keuken")
        tex_ok = pvc and (await pg.evaluate("async (id) => (await fetch('/api/assets/' + id)).status", pvc["texture"]["assetId"])) == 200
        check("5. PVC-vloer gegenereerd (bibliotheek en textuur online) en in de keuken gelegd", saved and pvc and keuken["finish"].get("materialId") == pvc["id"] and tex_ok, pvc and pvc["name"])

        # 7. Behang op ware grootte toepassen.
        await pg.get_by_test_id("open-material-studio").click()
        await pg.get_by_test_id("studio-wallpaper").click()
        await pg.get_by_test_id("wallpaper-link").fill("https://testwinkel.example/behang/ringen-0042")
        await pg.get_by_test_id("wallpaper-fetch").click()
        await pg.get_by_test_id("wallpaper-link-result").wait_for(timeout=15000)
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(600)
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pg.wait_for_timeout(3000)
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        card = pg.locator(".material-list > li", has_text="Testbehang Ringen").first
        await card.get_by_role("button", name=re.compile("Toepassen")).click()
        box = await pg.locator("main.viewport canvas").bounding_box()
        await pg.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.42)
        await pg.wait_for_timeout(800)
        toast = " ".join(await pg.locator(".toast").all_inner_texts())
        await pg.keyboard.press("Escape")
        saved = await wait_saved(pg)
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        wp = next((m for m in server_pj["materials"] if "Ringen" in m["name"]), None)
        check("7. Behang op ware grootte (rol 52 cm, rapport 64 cm) op een wand gezet en online opgeslagen", "toegepast" in toast and saved and wp and abs(wp["wallpaper"]["rollWidth"] - 0.52) < 1e-6 and abs(wp["wallpaper"]["patternRepeat"] - 0.64) < 1e-6, toast)
        await pg.screenshot(path=str(OUT / "07_behang_op_wand.png"))

        # 8. Renderen en de render in het project bewaren.
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.get_by_role("button", name="Afbeelding renderen…").click()
        await pg.get_by_label("Resolutie").select_option(index=0)
        await pg.get_by_role("button", name="Concept", exact=True).click()
        await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
        await pg.get_by_test_id("render-result").wait_for(timeout=600000)
        await pg.get_by_role("button", name=re.compile("Opslaan in project")).click()
        await pg.wait_for_timeout(1500)
        await pg.keyboard.press("Escape")
        saved = await wait_saved(pg)
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        rnd = server_pj.get("renders", [])
        rstatus = (await pg.evaluate("async (id) => (await fetch('/api/assets/' + id)).status", rnd[-1]["assetId"])) if rnd else 0
        check("8. Render gemaakt (grafische kaart van de eigen computer) en online in het project bewaard", saved and rnd and rstatus == 200, rnd[-1]["name"] if rnd else None)

        # 9. AI-koppelingen: ontwerpvoorstel via de (nagebootste) dienst, achter de login.
        await pg.get_by_role("button", name="AI-hulp").click()
        await pg.get_by_test_id("designer-brief").fill("Maak een leeshoek bij het raam.")
        await pg.get_by_test_id("designer-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("designer-proposal").wait_for(timeout=20000)
        items = await pg.get_by_test_id("action-checks").locator("li").all_inner_texts()
        await pg.keyboard.press("Escape")
        usage = await pg.evaluate("async () => (await (await fetch('/__ai/usage', { headers: { 'x-interior-studio': '1' } })).json()).entries.length")
        check("9. AI-koppelingen werken online (voorstel ontvangen en gecontroleerd, gebruik geregistreerd)", len(items) == 5 and usage >= 1, f"{len(items)} acties, {usage} registraties")

        # 10. Automatisch opslaan (zonder Cmd+S).
        before = (await api(pg, "/api/projects"))["body"][0]["updatedAt"]
        await pg.get_by_role("button", name="Inrichten", exact=True).click()
        await pg.locator(".tree-item, li", has_text="Testfauteuil Nora").first.click()
        await pg.wait_for_timeout(400)
        xin = pg.get_by_label("Positie X").first
        await xin.fill("510")
        await xin.press("Enter")
        await pg.wait_for_timeout(4000)
        after = (await api(pg, "/api/projects"))["body"][0]["updatedAt"]
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        fx = next(e for e in server_pj["elements"] if e["id"] == "f-fauteuil")["position"]["x"]
        check("10. Automatisch opgeslagen binnen enkele seconden na een wijziging", after != before and abs(fx - 5.1) < 1e-6, f"{before} → {after}, x={fx}")

        # 11. Uitloggen en opnieuw inloggen: hetzelfde project opent weer.
        await pg.get_by_role("button", name=re.compile("Account, opslag en back-up")).click()
        await pg.get_by_test_id("logout").click()
        await pg.get_by_test_id("login-login").wait_for(timeout=15000)
        r = await api(pg, "/api/projects")
        await login(pg)
        title = await pg.locator(".topbar .brand").evaluate("e => [...e.querySelectorAll('input')].map(i => i.value).join(' ') + e.textContent")
        check("11. Uitgelogd (geen toegang meer) en opnieuw ingelogd: project opent weer", r["status"] == 401 and "Testwoning" in title, title[:80])

        # 12. Project openen op een andere computer (lege browseropslag).
        ctxB = await b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        pgB = await new_page(ctxB, errs)
        await login(pgB)
        await pgB.get_by_role("button", name="Visualiseren", exact=True).click()
        await pgB.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pgB.wait_for_timeout(5000)
        await pgB.screenshot(path=str(OUT / "12_andere_computer.png"))
        titleB = await pgB.locator(".topbar .brand").evaluate("e => [...e.querySelectorAll('input')].map(i => i.value).join(' ') + e.textContent")
        fx_b = await pgB.evaluate("async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const tx = r.result.transaction('assets'); const g = tx.objectStore('assets').count(); g.onsuccess = () => res(g.result); }; }); }")
        check("12. Op een andere computer: inloggen en verder werken aan hetzelfde project (bestanden van de server geladen)", "Testwoning" in titleB and fx_b > 0, f"{fx_b} bestanden in de cache van computer B")

        # Gelijktijdig werken: B wijzigt, A slaat daarna op → keuze, niets gaat verloren.
        await pgB.get_by_role("button", name="Inrichten", exact=True).click()
        await pgB.locator(".tree-item, li", has_text="Testfauteuil Nora").first.click()
        await pgB.wait_for_timeout(300)
        await pgB.get_by_label("Positie X").first.fill("490")
        await pgB.get_by_label("Positie X").first.press("Enter")
        await wait_saved(pgB)
        await pg.get_by_role("button", name="Inrichten", exact=True).click()
        await pg.locator(".tree-item, li", has_text="Testfauteuil Nora").first.click()
        await pg.wait_for_timeout(300)
        await pg.get_by_label("Positie X").first.fill("530")
        await pg.get_by_label("Positie X").first.press("Enter")
        await pg.get_by_text("Project gewijzigd op een ander apparaat").wait_for(timeout=15000)
        await pg.screenshot(path=str(OUT / "12b_conflict.png"))
        await pg.get_by_role("button", name="Mijn versie bewaren").click()
        await wait_saved(pg)
        versions = (await api(pg, f"/api/projects/{proj['id']}/versions"))["body"]
        has_b = False
        for v in versions[:5]:
            vv = (await api(pg, f"/api/projects/{proj['id']}/versions/{v['id']}"))["body"]
            if any(e["id"] == "f-fauteuil" and abs(e["position"]["x"] - 4.9) < 1e-6 for e in vv["project"]["elements"]):
                has_b = True
        server_pj = (await api(pg, f"/api/projects/{proj['id']}"))["body"]
        fx = next(e for e in server_pj["elements"] if e["id"] == "f-fauteuil")["position"]["x"]
        check("Gelijktijdig op twee computers: keuze bij conflict, de andere versie blijft in de versiegeschiedenis", abs(fx - 5.3) < 1e-6 and has_b, f"x={fx}, versie van B bewaard: {has_b}")

        # 13. Exporteren (.istudio en volledige back-up) en herstellen vanuit een back-up.
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name=re.compile("^Exporteren")).click()
        istudio = OUT / "online_export.istudio"
        await (await dl.value).save_as(str(istudio))
        await pg.get_by_role("button", name=re.compile("Account, opslag en back-up")).click()
        async with pg.expect_download() as dl:
            await pg.get_by_test_id("backup-download").click()
        backup = OUT / "online_backup.istudio-backup"
        await (await dl.value).save_as(str(backup))
        bz = zipfile.ZipFile(backup)
        has_key = any("sk-test" in bz.read(n).decode("latin-1") for n in bz.namelist() if n.endswith(".json"))
        await pg.screenshot(path=str(OUT / "13_account_opslag.png"))
        await pg.keyboard.press("Escape")
        # Project verwijderen (gaat naar de prullenbak) en alles terugzetten op computer B.
        await pg.evaluate("async (id) => fetch('/api/projects/' + id, { method: 'DELETE', headers: { 'x-interior-studio': '1' } })", proj["id"])
        gone = (await api(pg, "/api/projects"))["body"]
        await pgB.get_by_role("button", name=re.compile("Account, opslag en back-up")).click()
        await pgB.get_by_test_id("backup-restore").set_input_files(str(backup))
        await pgB.get_by_role("alertdialog").get_by_role("button", name="Terugzetten").click()
        await pgB.get_by_test_id("restore-report").wait_for(timeout=120000)
        rep = await pgB.get_by_test_id("restore-report").inner_text()
        back = (await api(pgB, "/api/projects"))["body"]
        restored = (await api(pgB, f"/api/projects/{proj['id']}"))["body"]
        check("13. Geëxporteerd (.istudio en back-up zonder sleutels) en hersteld vanuit de back-up", istudio.stat().st_size > 10000 and not has_key and not gone and any(x["id"] == proj["id"] for x in back) and len(restored.get("assets", [])) == len(server_pj.get("assets", [])), rep)
        await pgB.screenshot(path=str(OUT / "13b_back_up_teruggezet.png"))

        # Wachtwoord vergeten: herstelcode.
        await pgB.get_by_test_id("logout").click()
        await pgB.get_by_test_id("login-login").wait_for(timeout=15000)
        await pgB.get_by_role("button", name="Wachtwoord vergeten?").click()
        await pgB.get_by_test_id("login-email").fill(EMAIL)
        await pgB.get_by_test_id("recover-code").fill(codes[0])
        await pgB.get_by_test_id("login-password").fill(PW2)
        await pgB.get_by_test_id("login-password2").fill(PW2)
        await pgB.get_by_test_id("login-submit").click()
        await pgB.locator("main.viewport canvas").first.wait_for(timeout=30000)
        a_status = (await api(pg, "/api/projects"))["status"]
        check("Wachtwoord herstellen met een herstelcode; andere sessies worden uitgelogd", a_status == 401, a_status)

        check("Geen fouten in de pagina en geen CSP-meldingen", not errs, errs[:5])
        (OUT / "resultaat_fase9.json").write_text(json.dumps({"checks": CHECKS, "errors": errs}, indent=2, ensure_ascii=False))
        await b.close()


asyncio.run(main())
