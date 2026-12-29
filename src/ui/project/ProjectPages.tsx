import { useUiStore } from '../../store/uiStore';
import { BudgetPage } from './BudgetPage';
import { ComparePage } from './ComparePage';
import { MoodboardsPage } from './MoodboardsPage';
import { PalettesPage } from './PalettesPage';
import { PresentationPage } from './PresentationPage';
import { ProductsPage } from './ProductsPage';
import { ShoppingPage } from './ShoppingPage';
import { VariantsPage } from './VariantsPage';

/** Het onderdeel Project: een eigen pagina over de werkruimte heen (de 3D-scène blijft geladen voor opnames). */
export function ProjectPages() {
  const page = useUiStore((s) => s.projectPage);
  return (
    <section className="project-page" aria-label="Project">
      {page === 'varianten' && <VariantsPage />}
      {page === 'vergelijken' && <ComparePage />}
      {page === 'moodboards' && <MoodboardsPage />}
      {page === 'paletten' && <PalettesPage />}
      {page === 'producten' && <ProductsPage />}
      {page === 'budget' && <BudgetPage />}
      {page === 'boodschappen' && <ShoppingPage />}
      {page === 'presentatie' && <PresentationPage />}
    </section>
  );
}
