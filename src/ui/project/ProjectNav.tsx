import { BookOpenText, Columns2, FileText, Layers3, LayoutDashboard, ListChecks, Palette, ShoppingCart, Wallet } from 'lucide-react';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore, type ProjectPage } from '../../store/uiStore';
import { useAiSettings } from '../../integrations/aiSettings';

const PAGES: { id: ProjectPage; label: string; icon: typeof Layers3; key: string }[] = [
  { id: 'varianten', label: 'Ontwerpvarianten', icon: Layers3, key: '1' },
  { id: 'vergelijken', label: 'Vergelijken', icon: Columns2, key: '2' },
  { id: 'moodboards', label: 'Moodboards', icon: LayoutDashboard, key: '3' },
  { id: 'paletten', label: 'Materialen en kleuren', icon: Palette, key: '4' },
  { id: 'producten', label: 'Productoverzicht', icon: ListChecks, key: '5' },
  { id: 'budget', label: 'Budget', icon: Wallet, key: '6' },
  { id: 'boodschappen', label: 'Boodschappenlijst', icon: ShoppingCart, key: '7' },
  { id: 'presentatie', label: 'Interieurplan (PDF)', icon: FileText, key: '8' },
];

export { PAGES as PROJECT_PAGES };

export function ProjectNav() {
  const page = useUiStore((s) => s.projectPage);
  const variants = useProjectStore((s) => s.project.variants.length);
  const boards = useProjectStore((s) => s.project.moodboards.length);
  const count: Partial<Record<ProjectPage, number>> = { varianten: variants, moodboards: boards };
  // Budget staat standaard uit de navigatie (AI-instellingen > Privacy en weergave); de gegevens blijven.
  const showBudget = useAiSettings((s) => s.showBudget);
  return (
    <div className="section project-nav">
      <h3 className="section-title">
        <BookOpenText size={12} /> Project
      </h3>
      <ul>
        {PAGES.filter((p) => p.id !== 'budget' || showBudget || page === 'budget').map(({ id, label, icon: Icon, key }) => (
          <li key={id}>
            <button type="button" aria-current={page === id ? 'page' : undefined} onClick={() => useUiStore.getState().setProjectPage(id)} data-tip={`${label}  ⌥${key}`} data-tip-pos="right">
              <Icon size={15} />
              <span>{label}</span>
              {count[id] !== undefined && <span className="count">{count[id]}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">Alles wordt automatisch opgeslagen in het project. Ongedaan maken met ⌘Z.</p>
    </div>
  );
}
