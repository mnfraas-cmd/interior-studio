/**
 * AI Interior Designer, assistent en Personal Shopper (fase 8.4–8.6).
 *
 * Het taalmodel krijgt een compacte, feitelijke samenvatting van het project (maten in meters,
 * coördinaten, deuren en ramen, meubels, vergrendelingen, beschikbare producten en materialen)
 * en mag alleen antwoorden met acties uit core/designActions. Die worden altijd vooraf
 * gecontroleerd en pas na goedkeuring toegepast.
 */
import { askConsent } from '../ui/ai/consent';
import { AiError, providerLabel, runLlm, type JsonSchema, type LlmContent } from './aiClient';
import { useAiSettings } from './aiSettings';
import { parseActions, type DesignAction } from '../core/designActions';
import { signedArea } from '../core/polygon';
import { targetKey } from '../model/surfaceTarget';
import type { Product } from '../model/product';
import type { Material } from '../model/materials';
import type { FurnitureElement, OpeningElement, Project, WallElement } from '../model/types';

const r2 = (v: number) => Math.round(v * 100) / 100;
const degOf = (rad: number) => Math.round((((rad * 180) / Math.PI) % 360 + 360) % 360);

export interface SummaryOptions {
  library: Product[];
  materials: Material[];
  favoritesOnly?: boolean;
  areaId?: string | null;
}

/** Feitelijke projectsamenvatting voor het taalmodel. Geen bestanden, geen afbeeldingen. */
export function projectSummary(project: Project, o: SummaryOptions): Record<string, unknown> {
  const locks = project.aiLocks ?? { elementIds: [], surfaceKeys: [] };
  const els = project.elements;
  const walls = els.filter((e): e is WallElement => e.type === 'wall');
  const mats = new Map([...o.materials, ...project.materials].map((m) => [m.id, m]));
  const areas = els.filter((e) => e.type === 'area' && (!o.areaId || e.id === o.areaId));
  const prodOf = (id: string) => project.products.find((p) => p.id === id) ?? o.library.find((p) => p.id === id);
  const library = [...o.library]
    .filter((p) => p.width && p.depth && p.height)
    .filter((p) => !o.favoritesOnly || p.favorite)
    .sort((a, b) => Number(b.favorite) - Number(a.favorite))
    .slice(0, 80);
  return {
    eenheden: 'meter; x naar rechts, z naar beneden op de plattegrond; rotationDeg 0 = voorkant naar +z, 90 = naar +x, 180 = naar -z, 270 = naar -x',
    variant: project.variants.find((v) => v.id === project.activeVariantId)?.name ?? '',
    notities: project.variants.find((v) => v.id === project.activeVariantId)?.notes ?? '',
    verdiepingen: project.floors.map((f) => ({ id: f.id, naam: f.name, hoogte: r2(f.height) })),
    ruimtes: areas.map((a) => a.type === 'area' && ({ id: a.id, naam: a.name, verdieping: a.floorId, contour: a.points.map((p) => [r2(p.x), r2(p.z)]), oppervlakte_m2: r2(Math.abs(signedArea(a.points))), vloer: mats.get(a.finish.materialId ?? '')?.name ?? null, vloer_vergrendeld: locks.surfaceKeys.includes(targetKey({ kind: 'floor', areaId: a.id })) })),
    muren: walls.map((w) => ({ id: w.id, naam: w.name, a: [r2(w.a.x), r2(w.a.z)], b: [r2(w.b.x), r2(w.b.z)], dikte: r2(w.thickness), links: mats.get(w.faces.left.materialId ?? '')?.name ?? null, rechts: mats.get(w.faces.right.materialId ?? '')?.name ?? null })),
    openingen: els
      .filter((e): e is OpeningElement => e.type === 'opening')
      .map((o2) => {
        const w = walls.find((x) => x.id === o2.wallId);
        const len = w ? Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) : 1;
        const c = w ? { x: w.a.x + ((w.b.x - w.a.x) / len) * o2.offset, z: w.a.z + ((w.b.z - w.a.z) / len) * o2.offset } : null;
        return { id: o2.id, soort: o2.kind === 'door' ? 'deur' : o2.kind === 'window' ? 'raam' : 'doorgang', naam: o2.name, muur: o2.wallId, midden: c ? [r2(c.x), r2(c.z)] : null, breedte: r2(o2.width), borstwering: r2(o2.sill), draaitNaar: o2.kind === 'door' ? (o2.opensToRight ? 'rechterzijde van de muur' : 'linkerzijde van de muur') : null };
      }),
    meubels: els
      .filter((e): e is FurnitureElement => e.type === 'furniture')
      .map((f) => ({ id: f.id, naam: f.name, product: f.productId, categorie: prodOf(f.productId)?.category ?? null, b: r2(f.width), d: r2(f.depth), h: r2(f.height), x: r2(f.position.x), z: r2(f.position.z), rotationDeg: degOf(f.rotation), boven_vloer: r2(f.elevation), vergrendeld: locks.elementIds.includes(f.id) })),
    beschikbare_producten: library.map((p) => ({ id: p.id, naam: p.name, merk: p.brand || null, categorie: p.category, b: r2(p.width!), d: r2(p.depth!), h: r2(p.height!), prijs: p.price ?? null, favoriet: p.favorite })),
    beschikbare_materialen: o.materials.slice(0, 60).map((m) => ({ id: m.id, naam: m.name, categorie: m.category })),
    moodboards: project.moodboards.map((m) => m.name),
  };
}

const ACTION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['move', 'rotate', 'add_product', 'remove', 'replace_product', 'set_material'] },
    elementId: { type: 'string' },
    productId: { type: 'string' },
    materialId: { type: 'string' },
    x: { type: 'number' },
    z: { type: 'number' },
    rotationDeg: { type: 'number' },
    floorId: { type: 'string' },
    target: { type: 'object', properties: { kind: { type: 'string', enum: ['floor', 'ceiling', 'wall'] }, areaId: { type: 'string' }, wallId: { type: 'string' }, side: { type: 'string', enum: ['left', 'right'] } } },
    reason: { type: 'string' },
  },
  required: ['type', 'reason'],
};

const PROPOSAL_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Korte naam voor het voorstel' },
    summary: { type: 'string', description: 'Uitleg van het voorstel in het Nederlands, 2-5 zinnen' },
    actions: { type: 'array', items: ACTION_SCHEMA },
    notes: { type: 'array', items: { type: 'string' }, description: 'Aandachtspunten, onzekerheden of wat je niet kon doen' },
  },
  required: ['title', 'summary', 'actions'],
};

const DESIGNER_SYSTEM = `Je bent een ervaren interieurontwerper in een ontwerp-app. Je doet concrete, uitvoerbare voorstellen.
Regels:
- Gebruik alleen id's uit de projectsamenvatting. Gebruik alleen producten uit "beschikbare_producten" of al geplaatste producten, en alleen materialen uit "beschikbare_materialen". Verzin geen producten, maten of prijzen.
- Muren, deuren en ramen blijven altijd zoals ze zijn. Vergrendelde meubels en oppervlakken laat je ongemoeid.
- Coördinaten zijn het midden van het meubel in meters. Houd rekening met de maten (b × d), muurdikte, de draaicirkel van deuren, ramen (geen hoge kasten voor een raam), en een doorloop van minimaal 60 cm (liefst 80-90 cm).
- Leg in "reason" per actie kort uit waarom. Antwoord in het Nederlands.
- Kun je iets niet goed uitvoeren met de beschikbare producten, zeg dat dan in "notes" in plaats van te gokken.`;

export interface DesignProposal {
  title: string;
  summary: string;
  actions: DesignAction[];
  notes: string[];
  rejected: number;
  source: string;
}

async function consentForSummary(title: string, extra: string[] = []): Promise<boolean> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  if (!s.privacy.sendProjectSummary) throw new AiError('Het meesturen van een projectsamenvatting staat uit in de AI-instellingen (Privacy).', 412);
  return askConsent({ provider: s.llm.provider, title, data: ['een tekstsamenvatting van het project: ruimtes, maten, muren, deuren, ramen, meubels en hun posities, vergrendelingen', 'namen, maten en prijzen van producten en materialen uit je bibliotheek (geen afbeeldingen of bestanden)', ...extra] });
}

export async function requestDesignProposal(project: Project, brief: string, o: SummaryOptions, signal?: AbortSignal): Promise<DesignProposal> {
  if (!(await consentForSummary('Ontwerpvoorstel', ['je opdracht']))) throw new AiError('Niet verstuurd.', 499);
  const s = useAiSettings.getState();
  const summary = projectSummary(project, o);
  const res = await runLlm<Record<string, unknown>>(
    {
      task: 'ontwerpvoorstel',
      system: DESIGNER_SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'text', text: `Project:\n${JSON.stringify(summary)}\n\nOpdracht: ${brief.slice(0, 2000)}` }] }],
      output: { name: 'design_proposal', description: 'Een concreet ontwerpvoorstel met acties', schema: PROPOSAL_SCHEMA },
      maxTokens: 3000,
    },
    signal,
  );
  const d = res.data ?? {};
  const { actions, rejected } = parseActions(d.actions);
  return {
    title: typeof d.title === 'string' ? d.title.slice(0, 80) : 'AI-voorstel',
    summary: typeof d.summary === 'string' ? d.summary.slice(0, 1500) : '',
    actions,
    notes: Array.isArray(d.notes) ? d.notes.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 300)).slice(0, 8) : [],
    rejected,
    source: `${providerLabel(s.llm.provider!)} ${res.model}`,
  };
}

// ---------------- Assistent (8.6) ----------------

const ANSWER_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: 'Antwoord in het Nederlands' },
    actions: { type: 'array', items: ACTION_SCHEMA, description: 'Alleen als de gebruiker om een wijziging vraagt' },
  },
  required: ['answer', 'actions'],
};

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export async function askAssistant(project: Project, history: ChatTurn[], o: SummaryOptions & { includeProject: boolean }, signal?: AbortSignal): Promise<{ answer: string; actions: DesignAction[]; rejected: number; source: string }> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  const ok = o.includeProject ? await consentForSummary('Assistent', ['je vraag en het gesprek tot nu toe']) : await askConsent({ provider: s.llm.provider, title: 'Assistent', data: ['je vraag en het gesprek tot nu toe (zonder projectgegevens)'] });
  if (!ok) throw new AiError('Niet verstuurd.', 499);
  const system = `${DESIGNER_SYSTEM}\nJe bent nu de assistent in de app. Beantwoord vragen kort en concreet. Stel alleen acties voor als de gebruiker om een wijziging vraagt; de gebruiker keurt ze eerst goed.`;
  const messages: { role: 'user' | 'assistant'; content: LlmContent[] }[] = history.slice(-10).map((t) => ({ role: t.role, content: [{ type: 'text', text: t.text.slice(0, 4000) }] }));
  if (o.includeProject && messages.length) {
    const last = messages[messages.length - 1];
    last.content = [{ type: 'text', text: `Project:\n${JSON.stringify(projectSummary(project, o))}` }, ...last.content];
  }
  const res = await runLlm<Record<string, unknown>>({ task: 'assistent', system, messages, output: { name: 'answer', description: 'Antwoord en eventuele acties', schema: ANSWER_SCHEMA }, maxTokens: 2000 }, signal);
  const d = res.data ?? {};
  const { actions, rejected } = parseActions(d.actions);
  return { answer: typeof d.answer === 'string' ? d.answer.slice(0, 4000) : res.text.slice(0, 4000) || 'Geen antwoord ontvangen.', actions, rejected, source: `${providerLabel(s.llm.provider)} ${res.model}` };
}

// ---------------- Personal Shopper (8.5) ----------------

const PRODUCTS_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    products: {
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string', description: 'Directe link naar de productpagina bij een webshop' }, reason: { type: 'string' } }, required: ['name', 'url'] },
    },
  },
  required: ['products'],
};

export interface ShopperCandidate {
  name: string;
  url: string;
  reason: string;
}

export async function searchProducts(query: string, constraints: string, signal?: AbortSignal): Promise<{ candidates: ShopperCandidate[]; sources: { url: string; title: string }[]; source: string }> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  if (!(await askConsent({ provider: s.llm.provider, title: 'Producten zoeken op internet', data: ['je zoekopdracht en wensen (tekst)', 'de dienst zoekt op internet (webzoeken kan extra kosten per zoekopdracht hebben)'] }))) throw new AiError('Niet verstuurd.', 499);
  const res = await runLlm<Record<string, unknown>>(
    {
      task: 'productzoeken',
      system: 'Je zoekt echte, nu verkrijgbare meubels en woonproducten bij webshops (bij voorkeur leverbaar in Nederland). Geef alleen producten die je op internet hebt gevonden, met de directe link naar de productpagina. Verzin geen links, prijzen of maten. Antwoord in het Nederlands.',
      messages: [{ role: 'user', content: [{ type: 'text', text: `Zoek: ${query.slice(0, 500)}\nWensen: ${constraints.slice(0, 500) || 'geen'}\nGeef maximaal 8 producten.` }] }],
      output: { name: 'products', description: 'Gevonden producten', schema: PRODUCTS_SCHEMA },
      webSearch: true,
      maxTokens: 2500,
    },
    signal,
  );
  const list = Array.isArray((res.data as Record<string, unknown> | null)?.products) ? ((res.data as Record<string, unknown>).products as unknown[]) : [];
  const candidates = list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ name: String(x.name ?? '').slice(0, 120), url: String(x.url ?? ''), reason: String(x.reason ?? '').slice(0, 240) }))
    .filter((c) => /^https:\/\//i.test(c.url))
    .slice(0, 8);
  return { candidates, sources: res.sources, source: `${providerLabel(s.llm.provider)} ${res.model}` };
}
