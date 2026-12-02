export interface Recipe {
  id: number;
  version: number;
  title: string;
  imageUrl: string;
  description: string;
  servings: string;
  prepTime: string;
  source: string;
  sourceUrl: string;
  rating: number;
  ingredients: string[];
  instructions: string[];
  notes: string;
  tags: string[];
  youtubeUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeInput {
  title: string;
  imageUrl: string;
  description: string;
  servings: string;
  prepTime: string;
  source: string;
  sourceUrl: string;
  rating: number;
  ingredients: string[];
  instructions: string[];
  notes: string;
  tags: string[];
  youtubeUrl: string;
  version?: number;
}

export interface TagStat {
  id: number;
  name: string;
  count: number;
}

export type ImportMode = 'merge' | 'replace';

export interface ImportSummary {
  importedRecipes: number;
  importedTags: number;
  importedImages: number;
  mode: ImportMode;
  totalRecipes: number;
  totalTags: number;
}

export type SearchScope = 'all' | 'title' | 'tag' | 'source';
export type SortOption = 'newest' | 'title' | 'rating' | 'time';
export type ViewLayout = 'grid' | 'list';
export type PrintMode = 'photo' | 'compact';
export type ActiveSection = 'all' | 'favorites' | 'videos' | 'tags' | 'backup' | 'rpi';
