"""Visuele WebGL-test van behang: rapport, verspringende aanzet, raam en doorlopende hoeken.
Meet op pixels in het wandaanzicht (dezelfde shader als 3D)."""
import asyncio, re
from PIL import Image
from playwright.async_api import async_playwright
import os
C = os.path.dirname(os.path.abspath(__file__)) + "/"
RESULTS = []

def check(name, ok, detail=""):
    RESULTS.append((name, ok, detail))
    print(("OK   " if ok else "FOUT ") + name + ("  " + detail if detail else ""))

def is_red(p):
    r, g, b = p[:3]
    return r > 120 and r > g + 60 and r > b + 60

def runs(vals):
    out, cur = [], []
    for i, v in enumerate(vals):
        if v: cur.append(i)
        elif cur: out.append(sum(cur) / len(cur)); cur = []
    if cur: out.append(sum(cur) / len(cur))
    return out

async def fill_len(pg, label, value):
    f = pg.get_by_label(label, exact=True)
    await f.fill(value); await f.press("Enter")

async def measure(pg, tag):
    """Opent geen nieuw aanzicht; meet het huidige wandaanzicht."""
    await pg.wait_for_timeout(1500)
    path = C + f"p5v_{tag}.png"
    await pg.screenshot(path=path)
    info = await pg.evaluate("""() => {
      const r = document.querySelector('.wv-outline'); const svg = r.ownerSVGElement.getBoundingClientRect();
      return { x: svg.left + +r.getAttribute('x'), y: svg.top + +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'),
               title: document.querySelector('.wall-toolbar').innerText, note: [...document.querySelectorAll('.wall-note')].map(n => n.innerText).join(' | ') };
    }""")
    m = re.search(r"([\d,]+) cm × ([\d,]+) cm", info["title"])
    length = float(m.group(1).replace(",", ".")) / 100
    height = float(m.group(2).replace(",", ".")) / 100
    scale = info["w"] / length
    im = Image.open(path).convert("RGB")
    X = lambda xm: int(round(info["x"] + xm * scale))
    Y = lambda ym: int(round(info["y"] + info["h"] - ym * scale))
    def bands_at(xm):
        x = X(xm)
        col = [is_red(im.getpixel((x, y))) for y in range(Y(height) + 3, Y(0) - 3)]
        return [height - (r + 3) / scale for r in runs(col)]  # in meters vanaf de vloer (afgerond op pixels)
    def lines_at(ym):
        y = Y(ym)
        row = [is_red(im.getpixel((x, y))) for x in range(X(0) + 3, X(length) - 3)]
        return [(r + 3) / scale for r in runs(row)]
    return {"length": length, "height": height, "scale": scale, "bands_at": bands_at, "lines_at": lines_at, "inherited": "loopt door" in info["note"], "title": info["title"]}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await (await b.new_context(viewport={"width": 1500, "height": 950})).new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:4173/"); await pg.wait_for_timeout(1500)
        print("WebGL:", await pg.evaluate("() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); return g ? g.getParameter(g.VERSION) + ' / ' + (g.getExtension('WEBGL_debug_renderer_info') ? g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) : '?') : 'geen' }"))
        await pg.keyboard.press("r")
        box = await pg.locator("main.viewport canvas").bounding_box()
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        await pg.mouse.click(cx - 330, cy - 230); await pg.mouse.move(cx + 330, cy + 230, steps=4); await pg.mouse.click(cx + 330, cy + 230)
        await pg.keyboard.press("v"); await pg.keyboard.press("f"); await pg.wait_for_timeout(600)
        await pg.screenshot(path=C + "p5v_plan.png")
        im = Image.open(C + "p5v_plan.png").convert("L")
        def bands(vals, off):
            out, cur = [], []
            for i, v in enumerate(vals):
                if v < 60: cur.append(i)
                elif cur: out.append(off + sum(cur) / len(cur)); cur = []
            return out
        ys = bands([im.getpixel((int(cx), y)) for y in range(int(box["y"]), int(box["y"] + box["height"]))], int(box["y"]))
        xs = bands([im.getpixel((x, int(cy))) for x in range(int(box["x"]), int(box["x"] + box["width"]))], int(box["x"]))
        top, bottom, left, right = ys[0], ys[-1], xs[0], xs[-1]
        walls = {"boven": (cx + 120, top), "rechts": (right, cy + 40), "onder": (cx - 120, bottom), "links": (left, cy - 40)}
        # Raam in de bovenwand
        await pg.get_by_role("button", name="Raam", exact=True).click()
        await pg.mouse.move(cx - 80, top + 20); await pg.mouse.move(cx - 60, top, steps=5); await pg.mouse.click(cx - 60, top); await pg.wait_for_timeout(300)
        await pg.keyboard.press("v")

        await pg.get_by_role("button", name="Materialen").first.click()
        await pg.get_by_role("button", name="Handmatig", exact=True).click()
        await pg.get_by_label("Materiaalcategorie").select_option("wallpaper")
        await pg.get_by_role("button", name="Naadloze textuur").first.click()
        await pg.locator("label:has-text('Naadloze textuur uploaden') input[type=file]").first.set_input_files(C + "testbehang.png")
        await pg.wait_for_timeout(700)
        await pg.get_by_role("tab", name="Gegevens").click(); await pg.get_by_label("Materiaalnaam").fill("Testbehang")
        await pg.get_by_role("tab", name="Weergave en maten").click()
        for l, v in [("Textuurbreedte", "53"), ("Textuurhoogte", "64"), ("Rolbreedte", "53"), ("Rollengte", "1005"), ("Verticaal patroonrapport", "64")]:
            await fill_len(pg, l, v)
        await pg.get_by_label("Aanzet").select_option("offset")
        await pg.get_by_role("button", name="Half rapport").click()
        print("waarschuwingen editor:", await pg.locator(".warn-note").all_inner_texts())
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg.wait_for_timeout(400)

        for wname, pt in walls.items():
            await pg.mouse.click(*pt); await pg.wait_for_timeout(300)
            await pg.locator(".face-row", has_text="Ruimte").click(); await pg.wait_for_timeout(200)
            sel = pg.locator(".finish-editor select[aria-label='Materiaal']").first
            await sel.select_option(label="Behang · Testbehang"); await pg.wait_for_timeout(200)
            cb = pg.get_by_label(re.compile("Doorlopend rondom hoeken"))
            if not await cb.is_checked(): await cb.check()
            await pg.wait_for_timeout(200)

        data = {}
        for wname, pt in walls.items():
            await pg.mouse.click(*pt); await pg.wait_for_timeout(300)
            await pg.locator(".face-row", has_text="Ruimte").click()
            await pg.get_by_role("button", name="Wandaanzicht openen").first.click()
            await pg.get_by_role("button", name="Banen en panelen tonen").click()
            await pg.get_by_role("button", name=re.compile("Patroonrapporten tonen")).click()
            data[wname] = await measure(pg, wname)
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400)

        tol = 2.5  # pixels
        # 1) Rapport en verspringing op de bovenwand (met raam)
        w = data["boven"]
        px = lambda m: m * w["scale"]
        lines = w["lines_at"](0.3)
        seams = [l for l in lines]
        check("textuur begint op iedere baannaad (rode kolom elke 53 cm)", len(seams) >= 4 and all(abs(px(seams[i + 1] - seams[i] - 0.53)) < tol + 2 for i in range(len(seams) - 1)), f"{[round(s, 3) for s in seams]}")
        # banen: kolom 15 cm rechts van iedere naad
        cols = [s + 0.15 for s in seams if s + 0.15 < w["length"] - 0.05]
        phases = []
        for c in cols:
            bs = w["bands_at"](c)
            if len(bs) >= 2:
                diffs = [bs[i] - bs[i + 1] for i in range(len(bs) - 1)]
                ok = all(abs(px(d - 0.64)) < tol or abs(px(d - 0.64 * round(d / 0.64))) < tol for d in diffs)
                check(f"rapport van 64 cm in baan bij x={c:.2f}", ok, f"banden {[round(v, 3) for v in bs]}")
            if bs: phases.append(bs[0] % 0.64)
        drops = [((phases[i + 1] - phases[i]) % 0.64) for i in range(len(phases) - 1)]
        check("verspringende aanzet van 32 cm per baan", len(drops) >= 3 and all(abs(px(d - 0.32)) < tol for d in drops), f"{[round(d, 3) for d in drops]}")
        # 2) Raam: kolom door het raam (raam ligt links van het midden)
        found = False
        for c in [x / 100 for x in range(20, int(w["length"] * 100) - 20, 5)]:
            bs = w["bands_at"](c)
            if len(bs) >= 2 and max(bs[i] - bs[i + 1] for i in range(len(bs) - 1)) > 0.9:  # gat in de reeks = raam
                found = True
                ph = [v % 0.64 for v in bs]
                ok = max(ph) - min(ph) < tol / w["scale"] or (max(ph) - min(ph)) > 0.64 - tol / w["scale"]
                check(f"patroon loopt door boven en onder het raam (x={c:.2f})", ok, f"banden {[round(v, 3) for v in bs]}")
                break
        check("kolom door het raam gevonden", found)
        # 3) Hoeken: voor iedere doorlopende wand een buurwand met aansluitend patroon
        names = list(data)
        for bname in names:
            B = data[bname]
            if not B["inherited"]: continue
            b_first = B["lines_at"](0.3)[0] if B["lines_at"](0.3) else None
            b_bands = B["bands_at"](0.03)
            matched = False
            for aname in names:
                if aname == bname: continue
                A = data[aname]
                a_lines = A["lines_at"](0.3)
                if not a_lines or b_first is None: continue
                dA = A["length"] - a_lines[-1]
                total = (dA + b_first) % 0.53
                a_bands = A["bands_at"](A["length"] - 0.03)
                bands_ok = bool(a_bands and b_bands) and abs(px((a_bands[0] - b_bands[0]))) < tol + 1
                if min(total, 0.53 - total) * B["scale"] < tol + 1 and bands_ok:
                    matched = True
                    check(f"doorlopend rondom de hoek {aname} → {bname}", True, f"naadafstand {dA:.3f} + {b_first:.3f}, banden {a_bands[0]:.3f} / {b_bands[0]:.3f}")
                    break
            if not matched: check(f"doorlopend rondom de hoek → {bname}", False)
        check("geen paginafouten", not errs, str(errs[:3]))
        print(f"\n{sum(ok for _, ok, _ in RESULTS)} van {len(RESULTS)} controles geslaagd")
        await b.close()

asyncio.run(main())
