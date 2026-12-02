import { Play } from 'lucide-react';
import type { Recipe, ViewLayout } from '../types/recipe';
import { extractYouTubeId } from '../utils/scaling';
import { RecipeImage } from './RecipeImage';
import { StarRating } from './StarRating';

interface RecipeCardProps {
  recipe: Recipe;
  layout: ViewLayout;
  onSelect: (recipe: Recipe) => void;
  onTagClick: (tag: string) => void;
}

export function RecipeCard({ recipe, layout, onSelect, onTagClick }: RecipeCardProps) {
  const hasVideo = Boolean(extractYouTubeId(recipe.youtubeUrl));

  const metadataItems = [
    recipe.prepTime,
    recipe.servings,
    recipe.source,
    `v${recipe.version}`,
  ].filter(Boolean);

  if (layout === 'list') {
    return (
      <article
        onClick={() => onSelect(recipe)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(recipe);
          }
        }}
        className="group flex items-center gap-4 p-3 bg-white border border-[#E5E8E6] rounded-xl hover:border-[#C5D1CA] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F5E4B]"
      >
        <div className="relative w-24 h-18 rounded-lg overflow-hidden shrink-0 bg-[#EEF2EF]">
          <RecipeImage
            src={recipe.imageUrl}
            alt={recipe.title}
            className="w-full h-full transition-transform duration-200 group-hover:scale-105"
          />
          {hasVideo && (
            <span
              className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-md bg-black/70 text-white flex items-center justify-center"
              title="YouTube videót tartalmaz"
            >
              <Play className="w-3 h-3 fill-white" />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-4">
            <h3 className="font-display text-base font-semibold text-[#141715] group-hover:text-[#1F5E4B] transition-colors truncate">
              {recipe.title}
            </h3>
            <div className="shrink-0">
              <StarRating value={recipe.rating} size="sm" />
            </div>
          </div>

          {metadataItems.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#646D68] tabular-nums">
              {metadataItems.map((item, idx) => (
                <span key={`${item}-${idx}`} className="inline-flex items-center gap-2">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{item}</span>
                </span>
              ))}
            </div>
          )}

          {recipe.tags.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#1F5E4B]">
              {recipe.tags.map((tag, idx) => (
                <span key={tag} className="inline-flex items-center gap-2">
                  {idx > 0 && (
                    <span className="text-[#CBD2CE]" aria-hidden="true">
                      /
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTagClick(tag);
                    }}
                    className="hover:underline focus-visible:outline-none focus-visible:underline"
                  >
                    {tag}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={() => onSelect(recipe)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(recipe);
        }
      }}
      className="group flex flex-col bg-white border border-[#E5E8E6] rounded-xl overflow-hidden hover:border-[#C5D1CA] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F5E4B]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EEF2EF]">
        <RecipeImage
          src={recipe.imageUrl}
          alt={recipe.title}
          className="w-full h-full transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
        {hasVideo && (
          <span
            className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/75 text-white text-[11px] font-medium"
            title="YouTube videó elérhető"
          >
            <Play className="w-3 h-3 fill-white" />
            Videó
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-[17px] leading-snug font-semibold text-[#141715] group-hover:text-[#1F5E4B] transition-colors line-clamp-2">
            {recipe.title}
          </h3>
        </div>

        {recipe.description && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#5C645F] line-clamp-2">
            {recipe.description}
          </p>
        )}

        <div className="mt-auto pt-3.5 border-t border-[#F0F2F0] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#646D68] tabular-nums min-w-0">
              {recipe.prepTime && <span className="truncate">{recipe.prepTime}</span>}
              {recipe.prepTime && recipe.servings && <span aria-hidden="true">·</span>}
              {recipe.servings && <span className="truncate">{recipe.servings}</span>}
              {(recipe.prepTime || recipe.servings) && <span aria-hidden="true">·</span>}
              <span className="font-mono text-[11px] text-[#7A847E]">v{recipe.version}</span>
            </div>
            <div className="shrink-0">
              <StarRating value={recipe.rating} size="sm" />
            </div>
          </div>

          {(recipe.source || recipe.tags.length > 0) && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-1.5 text-[#1F5E4B] min-w-0 truncate">
                {recipe.tags.slice(0, 3).map((tag, idx) => (
                  <span key={tag} className="inline-flex items-center gap-1.5">
                    {idx > 0 && (
                      <span className="text-[#CBD2CE]" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTagClick(tag);
                      }}
                      className="hover:underline focus-visible:outline-none focus-visible:underline"
                    >
                      {tag}
                    </button>
                  </span>
                ))}
              </div>
              {recipe.source && (recipe.prepTime || recipe.servings) && (
                <span className="text-[11px] text-[#7A847E] truncate max-w-[120px] shrink-0">
                  {recipe.source}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
