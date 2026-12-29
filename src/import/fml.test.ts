import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { polygonArea } from '../core/polygon';
import { computeWallGeometries } from '../core/walls';
import { distance } from '../core/vec';
import type { AreaElement, OpeningElement, WallElement } from '../model/types';
import { analyzeFml, convertFml, defaultFmlOptions, FmlError, parseFmlText } from './fml';

const text = readFileSync(resolve(__dirname, '../test/fixtures/plattegrond-begane-grond.fml'), 'utf8');
const raw = parseFmlText(text);

describe('FML-analyse van de eigen plattegrond', () => {
  const analysis = analyzeFml(raw);
  const floor = analysis.floors[0];

  it('herkent eenheid, verdieping en aantallen', () => {
    expect(analysis.detectedUnit).toBe('cm');
    expect(analysis.floors).toHaveLength(1);
    expect(floor.name).toBe('Begane grond');
    expect(floor.height).toBe(258);
    expect(floor.wallCount).toBe(39);
    expect(floor.openings).toEqual({ door: 15, window: 9, opening: 1 });
    expect(floor.labels.map((l) => l.text)).toContain('Woonkamer');
    expect(floor.areasInFile).toBe(0);
    expect(floor.itemsInFile).toBe(0);
  });

  it('leidt gesloten ruimtes af uit de muren en koppelt de labels', () => {
    const names = floor.detectedRooms.flatMap((r) => r.names);
    // Analyse (in cm) en import (in m) geven hetzelfde netto oppervlak.
    const toilet = floor.detectedRooms.find((r) => r.names.includes('Toilet'))!;
    expect(toilet.areaFloor / 10000).toBeCloseTo(1.5, 6);
    for (const n of ['Woonkamer', 'Entree', 'Badkamer', 'Hal', 'Toilet', 'Trap', 'Kast wm/cv', 'Eetkamer', 'Keuken']) {
      expect(names).toContain(n);
    }
  });
});

describe('FML-conversie', () => {
  const analysis = analyzeFml(raw);
  const result = convertFml(raw, defaultFmlOptions(analysis));
  const walls = result.elements.filter((e): e is WallElement => e.type === 'wall');
  const openings = result.elements.filter((e): e is OpeningElement => e.type === 'opening');
  const areas = result.elements.filter((e): e is AreaElement => e.type === 'area');

  it('neemt muren, diktes en hoogtes exact over (cm → m)', () => {
    expect(walls).toHaveLength(39);
    expect(walls.every((w) => w.height === 2.58)).toBe(true);
    const back = walls[0];
    expect(back.a).toEqual({ x: 0.92, z: 0.16 });
    expect(back.b).toEqual({ x: 6.665, z: 0.16 });
    expect(back.thickness).toBe(0.32);
    expect(distance(back.a, back.b)).toBeCloseTo(5.745, 6);
  });

  it('klopt met meerdere referentiematen uit het bestand', () => {
    const xs = walls.flatMap((w) => [w.a.x, w.b.x]);
    const zs = walls.flatMap((w) => [w.a.z, w.b.z]);
    // Hart-op-hart buitenmaat: 15 → 676,5 cm en 16 → 1565,5 cm.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6.615, 6);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(15.495, 6);
    // Linkergevel eetkamer 15,940 → 15,1565.5: 625,5 cm.
    const eetGevel = walls.find((w) => w.a.x === 0.15 && w.a.z === 15.655)!;
    expect(distance(eetGevel.a, eetGevel.b)).toBeCloseTo(6.255, 6);
    // Wanddiktes uit het bestand.
    expect(new Set(walls.map((w) => w.thickness))).toEqual(new Set([0.32, 0.3, 0.28, 0.1, 0.2, 0.27, 0.285, 0.47, 0.09, 0.11, 0.07, 0.265]));
  });

  it('neemt openingen over met breedte, hoogte, borstwering en positie', () => {
    expect(openings).toHaveLength(25);
    expect(openings.filter((o) => o.kind === 'door')).toHaveLength(15);
    expect(openings.filter((o) => o.kind === 'window')).toHaveLength(9);
    expect(openings.filter((o) => o.kind === 'passage')).toHaveLength(1);

    // Dubbele tuindeuren in de achtergevel sluiten exact op elkaar aan.
    const back = walls[0];
    const doors = openings.filter((o) => o.wallId === back.id).sort((a, b) => a.offset - b.offset);
    expect(doors.map((d) => Math.round(d.offset * 1000) / 10)).toEqual([130.5, 189.5, 281, 341, 434, 494]);
    expect(doors[0].offset + doors[0].width / 2).toBeCloseTo(doors[1].offset - doors[1].width / 2, 6);

    // Raam in de eetkamergevel: 216,5 cm breed, borstwering 85, hoogte 130.
    const big = openings.find((o) => o.kind === 'window' && Math.abs(o.width - 2.165) < 1e-9)!;
    expect(big.sill).toBe(0.85);
    expect(big.height).toBe(1.3);
    // Hooggeplaatst badkamerraam: borstwering 130, hoogte 85.
    expect(openings.find((o) => Math.abs(o.width - 0.46) < 1e-9)).toMatchObject({ sill: 1.3, height: 0.85 });
  });

  it('maakt bewerkbare vloeren met netto oppervlak', () => {
    const toilet = areas.find((a) => a.name === 'Toilet')!;
    // Hartlijnen 558–676,5 × 1396,5–1565,5; binnenkant: min halve wanddiktes (5 / 13,5 / 5 / 14).
    expect(polygonArea(toilet.points)).toBeCloseTo((6.765 - 0.135 - 5.58 - 0.05) * (15.655 - 0.14 - 13.965 - 0.05), 4);
    expect(areas.find((a) => a.name.includes('Woonkamer'))).toBeTruthy();
    expect(areas.find((a) => a.name.includes('Eetkamer') && a.name.includes('Keuken'))).toBeTruthy();
  });

  it('bouwt voor iedere muur een gesloten contour met aansluitingen', () => {
    const geometry = computeWallGeometries(walls, openings);
    expect(geometry.size).toBe(39);
    for (const g of geometry.values()) {
      expect(g.footprint.length).toBeGreaterThanOrEqual(4);
      expect(polygonArea(g.footprint)).toBeGreaterThan(0);
    }
    const kinds = [...geometry.values()].flatMap((g) => [g.start.kind, g.end.kind]);
    expect(kinds.filter((k) => k === 'free')).toHaveLength(0);
  });

  it('weigert iets dat geen FML is', () => {
    expect(() => parseFmlText('geen json')).toThrow(FmlError);
    expect(() => parseFmlText('{"floors": []}')).toThrow(FmlError);
  });
});
