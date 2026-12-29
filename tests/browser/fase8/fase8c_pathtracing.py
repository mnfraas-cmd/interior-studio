"""Fase 8C browsertest: dezelfde camera gerenderd met raster en met path tracing.
Vereist de ingerichte testwoning uit fase 6 (tests/browser/testwoning_fase6_ingericht.istudio)."""
import asyncio, json, os, re, time
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
BASE = os.environ.get("BASE", "http://localhost:4173")
OUT = Path(os.environ.get("OUT", "/tmp/f8c"))
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = HERE.parent / "testwoning_fase6_ingericht.istudio"
RES = {}

async def render(pg, name, engine, quality):
    await pg.get_by_role("button", name="Afbeelding renderen…").click()
    await pg.wait_for_timeout(400)
    if engine == "pathtrace":
        await pg.get_by_test_id("engine-pathtrace").click()
    else:
        await pg.get_by_role("button", name="Snel (raster)").click()
    await pg.get_by_label("Resolutie").select_option(index=0)
    await pg.get_by_role("button", name=quality, exact=True).click()
    t = time.time()
    await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
    await pg.wait_for_timeout(1500)
    await pg.screenshot(path=str(OUT / f"{name}_bezig.png"))
    for _ in range(1800):
        if await pg.get_by_test_id("render-result").count():
            break
        foot = await pg.locator(".dialog footer").inner_text()
        if "mislukt" in foot:
            raise SystemExit("RENDER MISLUKT: " + foot)
        await pg.wait_for_timeout(500)
        if _ % 60 == 0:
            await pg.screenshot(path=str(OUT / f"{name}_bezig.png"))
    secs = time.time() - t
    meta = await pg.locator(".render-meta").inner_text()
    src = await pg.get_by_test_id("render-result").get_attribute("src")
    data = await pg.evaluate("async (u) => { const b = await (await fetch(u)).blob(); const r = new FileReader(); return await new Promise(res => { r.onload = () => res(r.result); r.readAsDataURL(b); }); }", src)
    import base64
    (OUT / f"{name}.png").write_bytes(base64.b64decode(data.split(",", 1)[1]))
    await pg.screenshot(path=str(OUT / f"{name}_paneel.png"))
    RES[name] = {"meta": meta, "seconds": round(secs, 1)}
    await pg.keyboard.press("Escape")
    await pg.wait_for_timeout(400)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        pg = await b.new_page(viewport={"width": 1440, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append("console: " + m.text[:300]))
        await pg.goto(BASE)
        await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg.wait_for_timeout(300)
        await pg.locator(".dialog input[type=file]").first.set_input_files(str(FIXTURE))
        await pg.wait_for_timeout(3000)
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pg.wait_for_timeout(4000)
        if not os.environ.get("SKIPRASTER"): await render(pg, "raster", "raster", "Concept")
        await render(pg, "pathtrace", "pathtrace", os.environ.get("PTQ", "Concept"))
        RES["errors"] = errs
        (OUT / "resultaat_8c.json").write_text(json.dumps(RES, indent=2, ensure_ascii=False))
        print(json.dumps(RES, indent=2, ensure_ascii=False))
        await b.close()

asyncio.run(main())
