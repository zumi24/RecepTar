import type { PrintMode, Recipe, RecipeInput, TagStat } from '../types/recipe';

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Szerver hiba (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchRecipes(): Promise<Recipe[]> {
  const res = await fetch('/api/recipes');
  return handleResponse<Recipe[]>(res);
}

export async function createRecipeApi(input: RecipeInput): Promise<Recipe> {
  const res = await fetch('/api/recipes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<Recipe>(res);
}

export async function updateRecipeApi(id: number, input: RecipeInput): Promise<Recipe> {
  const res = await fetch(`/api/recipes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<Recipe>(res);
}

export async function updateRecipeRatingApi(id: number, rating: number): Promise<Recipe> {
  const res = await fetch(`/api/recipes/${id}/rating`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating }),
  });
  return handleResponse<Recipe>(res);
}

export async function deleteRecipeApi(id: number): Promise<void> {
  const res = await fetch(`/api/recipes/${id}`, { method: 'DELETE' });
  await handleResponse(res);
}

export async function fetchTags(): Promise<TagStat[]> {
  const res = await fetch('/api/tags');
  return handleResponse<TagStat[]>(res);
}

export async function createTagApi(name: string): Promise<TagStat> {
  const res = await fetch('/api/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return handleResponse<TagStat>(res);
}

export async function renameTagApi(id: number, name: string): Promise<TagStat> {
  const res = await fetch(`/api/tags/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return handleResponse<TagStat>(res);
}

export async function deleteTagApi(id: number): Promise<void> {
  const res = await fetch(`/api/tags/${id}`, { method: 'DELETE' });
  await handleResponse(res);
}

export async function uploadRecipeImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch('/api/upload/image', {
    method: 'POST',
    body: formData,
  });
  const data = await handleResponse<{ imageUrl: string }>(res);
  return data.imageUrl;
}

export function getRecipePdfUrl(id: number, mode: PrintMode, scale: number): string {
  const params = new URLSearchParams({
    mode,
    scale: String(scale),
  });
  return `/api/recipes/${id}/pdf?${params.toString()}`;
}

export function getRecipePrintPageUrl(id: number, mode: PrintMode, scale: number): string {
  const params = new URLSearchParams({
    mode,
    scale: String(scale),
  });
  return `/api/recipes/${id}/print?${params.toString()}`;
}

export async function importBackupJson(
  payload: unknown,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  importedRecipes: number;
  importedTags: number;
  importedImages: number;
  mode: 'merge' | 'replace';
  totalRecipes: number;
  totalTags: number;
}> {
  const res = await fetch('/api/import/json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, data: payload }),
  });
  return handleResponse(res);
}

export async function importExcelDatabase(
  file: File,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  importedRecipes: number;
  importedTags: number;
  importedImages: number;
  mode: 'merge' | 'replace';
  totalRecipes: number;
  totalTags: number;
}> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);
  const res = await fetch('/api/import/excel', {
    method: 'POST',
    body: formData,
  });
  return handleResponse(res);
}
