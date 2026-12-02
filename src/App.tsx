import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Database,
  LayoutGrid,
  List,
  Menu,
  PlayCircle,
  Plus,
  Search,
  Server,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { DatabaseTransferView } from './components/DatabaseTransferView';
import { RaspberryPiGuide } from './components/RaspberryPiGuide';
import { RecipeCard } from './components/RecipeCard';
import { RecipeDetail } from './components/RecipeDetail';
import { RecipeFormModal } from './components/RecipeFormModal';
import { TagManagerView } from './components/TagManagerView';
import {
  createRecipeApi,
  createTagApi,
  deleteRecipeApi,
  deleteTagApi,
  fetchRecipes,
  fetchTags,
  renameTagApi,
  updateRecipeApi,
  updateRecipeRatingApi,
} from './services/api';
import type {
  ActiveSection,
  Recipe,
  RecipeInput,
  SearchScope,
  SortOption,
  TagStat,
  ViewLayout,
} from './types/recipe';
import { extractYouTubeId, parseTimeToMinutes } from './utils/scaling';
import { APP_VERSION } from './version';

const SEARCH_SCOPES: Array<{ value: SearchScope; label: string }> = [
  { value: 'all', label: 'Minden' },
  { value: 'title', label: 'Név' },
  { value: 'tag', label: 'Címke' },
  { value: 'source', label: 'Szerző' },
];

export default function App() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [tags, setTags] = useState<TagStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Navigation & filter state
  const [activeSection, setActiveSection] = useState<ActiveSection>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScope>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [layout, setLayout] = useState<ViewLayout>('grid');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Form modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);

  const loadAllData = useCallback(async () => {
    setError(null);
    try {
      const [recipeList, tagList] = await Promise.all([fetchRecipes(), fetchTags()]);
      setRecipes(recipeList);
      setTags(tagList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült betölteni a recepteket.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const selectedRecipe = useMemo(
    () => recipes.find((r) => r.id === selectedRecipeId) ?? null,
    [recipes, selectedRecipeId]
  );

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = recipes.filter((r) => {
      if (activeSection === 'favorites' && r.rating < 5) return false;
      if (activeSection === 'videos' && !extractYouTubeId(r.youtubeUrl)) return false;

      if (selectedTag) {
        const hasTag = r.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase());
        if (!hasTag) return false;
      }

      if (!q) return true;

      if (searchScope === 'title') {
        return r.title.toLowerCase().includes(q);
      }
      if (searchScope === 'tag') {
        return r.tags.some((t) => t.toLowerCase().includes(q));
      }
      if (searchScope === 'source') {
        return r.source.toLowerCase().includes(q);
      }

      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.source.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        r.ingredients.some((i) => i.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'hu');
      if (sortBy === 'rating') return b.rating - a.rating || b.id - a.id;
      if (sortBy === 'time') {
        return parseTimeToMinutes(a.prepTime) - parseTimeToMinutes(b.prepTime);
      }
      return b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id;
    });
  }, [recipes, activeSection, selectedTag, searchQuery, searchScope, sortBy]);

  const favoritesCount = useMemo(
    () => recipes.filter((r) => r.rating === 5).length,
    [recipes]
  );

  const videosCount = useMemo(
    () => recipes.filter((r) => Boolean(extractYouTubeId(r.youtubeUrl))).length,
    [recipes]
  );

  const handleOpenNewRecipe = () => {
    setEditingRecipe(null);
    setFormOpen(true);
  };

  const handleOpenEditRecipe = (recipe: Recipe) => {
    setEditingRecipe(recipe);
    setFormOpen(true);
  };

  const handleSaveRecipe = async (input: RecipeInput, existingId?: number) => {
    let saved: Recipe;
    if (existingId) {
      saved = await updateRecipeApi(existingId, input);
    } else {
      saved = await createRecipeApi(input);
    }
    await loadAllData();
    setFormOpen(false);
    setEditingRecipe(null);
    setSelectedRecipeId(saved.id);
    if (activeSection === 'tags' || activeSection === 'backup' || activeSection === 'rpi') {
      setActiveSection('all');
    }
  };

  const handleDeleteRecipe = async (id: number) => {
    await deleteRecipeApi(id);
    setSelectedRecipeId(null);
    await loadAllData();
  };

  const handleRateRecipe = async (id: number, rating: number) => {
    const updated = await updateRecipeRatingApi(id, rating);
    setRecipes((prev) => prev.map((r) => (r.id === id ? updated : r)));
  };

  const handleSelectSection = (section: ActiveSection) => {
    setActiveSection(section);
    setSelectedTag(null);
    setSelectedRecipeId(null);
    setMobileMenuOpen(false);
  };

  const handleSelectTag = (tagName: string) => {
    setActiveSection('all');
    setSelectedTag((prev) => (prev === tagName ? null : tagName));
    setSelectedRecipeId(null);
    setMobileMenuOpen(false);
  };

  const handleCreateTag = async (name: string) => {
    await createTagApi(name);
    await loadAllData();
  };

  const handleRenameTag = async (id: number, name: string) => {
    await renameTagApi(id, name);
    await loadAllData();
  };

  const handleDeleteTag = async (id: number) => {
    await deleteTagApi(id);
    setSelectedTag(null);
    await loadAllData();
  };

  const sectionHeading = useMemo(() => {
    if (selectedRecipe) return selectedRecipe.title;
    if (activeSection === 'tags') return 'Címkék kezelése';
    if (activeSection === 'backup') return 'Adatbázis import / export';
    if (activeSection === 'rpi') return 'Raspberry Pi 4 (5050)';
    if (selectedTag) return `Címke: ${selectedTag}`;
    if (activeSection === 'favorites') return 'Kedvenc receptek (5 csillag)';
    if (activeSection === 'videos') return 'Videós receptek';
    return 'Összes recept';
  }, [selectedRecipe, activeSection, selectedTag]);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand Wordmark */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E8E6] shrink-0">
        <button
          type="button"
          onClick={() => handleSelectSection('all')}
          className="font-display text-xl font-bold tracking-tight text-[#141715] hover:text-[#1F5E4B] transition-colors whitespace-nowrap shrink-0"
        >
          ReceptTár
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-[#646D68] hover:text-[#141715] rounded-lg"
          aria-label="Menü bezárása"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Sidebar Nav */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <nav className="space-y-1" aria-label="Fő navigáció">
          <button
            type="button"
            onClick={() => handleSelectSection('all')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'all' && !selectedTag && !selectedRecipe
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <BookOpen className="w-4 h-4 shrink-0" />
              Összes recept
            </span>
            <span className="text-xs font-mono tabular-nums text-[#646D68]">{recipes.length}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('favorites')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'favorites' && !selectedRecipe
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <Star className="w-4 h-4 shrink-0" />
              Kedvencek
            </span>
            <span className="text-xs font-mono tabular-nums text-[#646D68]">{favoritesCount}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('videos')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'videos' && !selectedRecipe
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <PlayCircle className="w-4 h-4 shrink-0" />
              Videós receptek
            </span>
            <span className="text-xs font-mono tabular-nums text-[#646D68]">{videosCount}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('tags')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'tags'
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <Tag className="w-4 h-4 shrink-0" />
              Címkék kezelése
            </span>
            <span className="text-xs font-mono tabular-nums text-[#646D68]">{tags.length}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('backup')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'backup'
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <Database className="w-4 h-4 shrink-0" />
              Import / Export
            </span>
            <span className="text-[11px] font-mono text-[#646D68]">XLSX/JSON</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('rpi')}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeSection === 'rpi'
                ? 'bg-[#ECF5F1] text-[#1F5E4B]'
                : 'text-[#37413C] hover:bg-[#F2F4F3]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              <Server className="w-4 h-4 shrink-0" />
              Raspberry Pi 4
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#646D68]">5050</span>
          </button>
        </nav>

        {/* Selectable Tags Directory */}
        <div className="pt-4 border-t border-[#ECEFED]">
          <div className="flex items-center justify-between px-3 mb-2">
            <span className="text-xs font-semibold text-[#646D68]">Címkék</span>
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag(null)}
                className="text-[11px] font-medium text-[#1F5E4B] hover:underline"
              >
                Szűrő törlése
              </button>
            )}
          </div>

          {tags.length === 0 ? (
            <p className="px-3 text-xs text-[#7A847E]">Nincsenek címkék.</p>
          ) : (
            <ul className="space-y-0.5">
              {tags.map((tag) => {
                const active = selectedTag?.toLowerCase() === tag.name.toLowerCase();
                return (
                  <li key={tag.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectTag(tag.name)}
                      className={`w-full flex items-center justify-between px-3 py-1.5 text-[13px] rounded-lg transition-colors ${
                        active
                          ? 'bg-[#1F5E4B] text-white font-medium'
                          : 'text-[#4B5550] hover:bg-[#F2F4F3] hover:text-[#141715]'
                      }`}
                    >
                      <span className="truncate">{tag.name}</span>
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          active ? 'text-white/80' : 'text-[#7A847E]'
                        }`}
                      >
                        {tag.count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Sidebar Version Footer */}
      <div className="px-5 py-3 border-t border-[#E5E8E6] flex items-center justify-between text-xs text-[#7A847E] shrink-0">
        <span>Verzió</span>
        <span className="font-mono tabular-nums font-medium text-[#4B5550]">{APP_VERSION}</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8F7] text-[#141715]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-[260px] lg:fixed lg:inset-y-0 bg-white border-r border-[#E5E8E6] z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-[270px] max-w-[85vw] bg-white h-full shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[260px]">
        {/* Top Bar Contract (3 clean zones, single line, 1 primary CTA) */}
        <header className="no-print sticky top-0 z-20 h-16 px-4 sm:px-8 bg-white/95 backdrop-blur-xs border-b border-[#E5E8E6] flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#4B5550] hover:text-[#141715] rounded-lg hover:bg-[#F2F4F3]"
              aria-label="Menü megnyitása"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#4B5550] truncate">
              {sectionHeading}
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpenNewRecipe}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Új recept
          </button>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8">
          {error && (
            <div className="no-print max-w-5xl mx-auto mb-6 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-4 text-sm text-[#B91C1C]">
              <span>{error}</span>
              <button
                type="button"
                onClick={loadAllData}
                className="text-xs font-semibold underline whitespace-nowrap"
              >
                Újrapróbálás
              </button>
            </div>
          )}

          {selectedRecipe ? (
            <RecipeDetail
              recipe={selectedRecipe}
              onBack={() => setSelectedRecipeId(null)}
              onEdit={handleOpenEditRecipe}
              onDelete={handleDeleteRecipe}
              onRate={handleRateRecipe}
              onTagClick={(tagName) => {
                setSelectedRecipeId(null);
                setActiveSection('all');
                setSelectedTag(tagName);
              }}
            />
          ) : activeSection === 'tags' ? (
            <TagManagerView
              tags={tags}
              onCreateTag={handleCreateTag}
              onRenameTag={handleRenameTag}
              onDeleteTag={handleDeleteTag}
              onSelectTagFilter={(tagName) => {
                setActiveSection('all');
                setSelectedTag(tagName);
              }}
            />
          ) : activeSection === 'backup' ? (
            <DatabaseTransferView
              recipeCount={recipes.length}
              tagCount={tags.length}
              onDataChanged={loadAllData}
            />
          ) : activeSection === 'rpi' ? (
            <RaspberryPiGuide
              recipeCount={recipes.length}
              onBackupImported={loadAllData}
              onOpenBackup={() => handleSelectSection('backup')}
            />
          ) : (
            <div className="no-print max-w-6xl mx-auto space-y-6">
              {/* Workspace Search & Filter Toolbar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#E5E8E6]">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 max-w-2xl">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#7A847E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        searchScope === 'title'
                          ? 'Keresés recept neve szerint...'
                          : searchScope === 'tag'
                          ? 'Keresés címke szerint (pl. Magyaros, Desszert)...'
                          : searchScope === 'source'
                          ? 'Keresés szerző vagy forrás szerint...'
                          : 'Keresés név, címke, szerző vagy hozzávaló szerint...'
                      }
                      className="w-full h-10 pl-10 pr-4 text-sm bg-white border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/20 focus:border-[#1F5E4B]"
                    />
                  </div>

                  {/* Search Scope Segmented Buttons */}
                  <div
                    className="inline-flex items-center p-1 bg-[#ECEFED] rounded-lg shrink-0 self-start sm:self-auto"
                    role="group"
                    aria-label="Keresés hatóköre"
                  >
                    {SEARCH_SCOPES.map((scope) => (
                      <button
                        key={scope.value}
                        type="button"
                        onClick={() => setSearchScope(scope.value)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          searchScope === scope.value
                            ? 'bg-white text-[#141715] shadow-xs'
                            : 'text-[#5C645F] hover:text-[#141715]'
                        }`}
                      >
                        {scope.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Right Toolbar: Sort + Grid/List View */}
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="text-xs text-[#646D68] font-mono tabular-nums whitespace-nowrap">
                    {filteredRecipes.length} recept
                  </span>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Rendezés"
                    className="h-9 px-3 text-xs font-medium bg-white border border-[#D4DBD7] rounded-lg text-[#37413C] focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/20 focus:border-[#1F5E4B]"
                  >
                    <option value="newest">Legújabb elöl</option>
                    <option value="title">Név szerint (A–Z)</option>
                    <option value="rating">Értékelés szerint</option>
                    <option value="time">Elkészítési idő szerint</option>
                  </select>

                  <div className="inline-flex items-center p-1 bg-[#ECEFED] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setLayout('grid')}
                      className={`p-1.5 rounded-md transition-colors ${
                        layout === 'grid'
                          ? 'bg-white text-[#141715] shadow-xs'
                          : 'text-[#5C645F] hover:text-[#141715]'
                      }`}
                      title="Kártyás nézet"
                      aria-label="Kártyás nézet"
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayout('list')}
                      className={`p-1.5 rounded-md transition-colors ${
                        layout === 'list'
                          ? 'bg-white text-[#141715] shadow-xs'
                          : 'text-[#5C645F] hover:text-[#141715]'
                      }`}
                      title="Lista nézet"
                      aria-label="Lista nézet"
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Active Tag Filter Banner */}
              {selectedTag && (
                <div className="flex items-center justify-between gap-4 px-4 py-2.5 bg-white border border-[#E5E8E6] rounded-xl text-xs">
                  <span className="text-[#4B5550]">
                    Szűrés címke alapján:{' '}
                    <strong className="font-semibold text-[#1F5E4B]">{selectedTag}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTag(null)}
                    className="font-medium text-[#5C645F] hover:text-[#141715] underline"
                  >
                    Szűrő kikapcsolása
                  </button>
                </div>
              )}

              {/* Loading Skeletons */}
              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-[#E5E8E6] rounded-xl overflow-hidden animate-pulse"
                    >
                      <div className="aspect-[4/3] bg-[#ECEFED]" />
                      <div className="p-4 space-y-3">
                        <div className="h-5 bg-[#ECEFED] rounded w-3/4" />
                        <div className="h-3.5 bg-[#F2F4F3] rounded w-full" />
                        <div className="h-3.5 bg-[#F2F4F3] rounded w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredRecipes.length === 0 ? (
                <div className="py-20 px-6 text-center bg-white border border-[#E5E8E6] rounded-2xl">
                  <h2 className="font-display text-xl font-semibold text-[#141715]">
                    Nincs a szűrésnek megfelelő recept
                  </h2>
                  <p className="mt-2 text-sm text-[#5C645F] max-w-md mx-auto">
                    {searchQuery || selectedTag
                      ? 'Próbálj más keresőszót vagy töröld az aktív címkeszűrőt.'
                      : 'Adj hozzá új receptet a jobb felső gombra kattintva.'}
                  </p>
                  <div className="mt-6 flex items-center justify-center gap-3">
                    {(searchQuery || selectedTag) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedTag(null);
                          setActiveSection('all');
                        }}
                        className="px-4 py-2 text-xs font-medium text-[#4B5550] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors"
                      >
                        Szűrők visszaállítása
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenNewRecipe}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      Új recept hozzáadása
                    </button>
                  </div>
                </div>
              ) : layout === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                  {filteredRecipes.map((recipe) => (
                    <RecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      layout="grid"
                      onSelect={(r) => setSelectedRecipeId(r.id)}
                      onTagClick={handleSelectTag}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredRecipes.map((recipe) => (
                    <RecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      layout="list"
                      onSelect={(r) => setSelectedRecipeId(r.id)}
                      onTagClick={handleSelectTag}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Add / Edit Recipe Modal */}
      {formOpen && (
        <RecipeFormModal
          initialRecipe={editingRecipe}
          availableTags={tags}
          onSave={handleSaveRecipe}
          onClose={() => {
            setFormOpen(false);
            setEditingRecipe(null);
          }}
        />
      )}
    </div>
  );
}
