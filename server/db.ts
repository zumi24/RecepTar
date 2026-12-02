import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type { Recipe, RecipeInput, TagStat } from '../src/types/recipe.ts';
import { sanitizeImageUrlField, sanitizeUrlField } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'recipes.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    servings TEXT NOT NULL DEFAULT '',
    prep_time TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    instructions_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    youtube_url TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
  );

  CREATE TABLE IF NOT EXISTS recipe_tags (
    recipe_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY (recipe_id, tag_id),
    FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );
`);

// Safe migration for existing databases created prior to recipe versioning
const recipeColumns = db
  .prepare<[], { name: string }>(`PRAGMA table_info(recipes)`)
  .all();
if (!recipeColumns.some((col) => col.name === 'version')) {
  db.exec(`ALTER TABLE recipes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;`);
}

interface RecipeRow {
  id: number;
  title: string;
  image_url: string;
  description: string;
  servings: string;
  prep_time: string;
  source: string;
  source_url: string;
  rating: number;
  ingredients_json: string;
  instructions_json: string;
  notes: string;
  youtube_url: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function safeJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string');
    }
    return [];
  } catch {
    return [];
  }
}

const getRecipeTagsStmt = db.prepare<[number], { name: string }>(`
  SELECT t.name
  FROM tags t
  INNER JOIN recipe_tags rt ON rt.tag_id = t.id
  WHERE rt.recipe_id = ?
  ORDER BY t.name COLLATE NOCASE ASC
`);

function mapRowToRecipe(row: RecipeRow): Recipe {
  const tagRows = getRecipeTagsStmt.all(row.id);
  return {
    id: row.id,
    version: row.version ?? 1,
    title: row.title,
    imageUrl: row.image_url,
    description: row.description,
    servings: row.servings,
    prepTime: row.prep_time,
    source: row.source,
    sourceUrl: row.source_url,
    rating: row.rating,
    ingredients: safeJsonStringArray(row.ingredients_json),
    instructions: safeJsonStringArray(row.instructions_json),
    notes: row.notes,
    tags: tagRows.map((t) => t.name),
    youtubeUrl: row.youtube_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeRecipeInput(input: Partial<RecipeInput>): RecipeInput {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const ratingRaw = Number(input.rating ?? 0);
  const rating = Number.isFinite(ratingRaw) ? Math.max(0, Math.min(5, Math.round(ratingRaw))) : 0;

  const ingredients = Array.isArray(input.ingredients)
    ? input.ingredients.map((line) => String(line).trim()).filter(Boolean)
    : [];

  const instructions = Array.isArray(input.instructions)
    ? input.instructions.map((step) => String(step).trim()).filter(Boolean)
    : [];

  const tags = Array.isArray(input.tags)
    ? Array.from(
        new Set(
          input.tags
            .map((t) => String(t).trim())
            .filter(Boolean)
            .slice(0, 20)
        )
      )
    : [];

  return {
    title,
    imageUrl: sanitizeImageUrlField(input.imageUrl),
    description: typeof input.description === 'string' ? input.description.trim() : '',
    servings: typeof input.servings === 'string' ? input.servings.trim() : '',
    prepTime: typeof input.prepTime === 'string' ? input.prepTime.trim() : '',
    source: typeof input.source === 'string' ? input.source.trim() : '',
    sourceUrl: sanitizeUrlField(input.sourceUrl),
    rating,
    ingredients,
    instructions,
    notes: typeof input.notes === 'string' ? input.notes.trim() : '',
    tags,
    youtubeUrl: sanitizeUrlField(input.youtubeUrl),
  };
}

const insertTagStmt = db.prepare(`INSERT OR IGNORE INTO tags (name) VALUES (?)`);
const findTagByNameStmt = db.prepare<[string], { id: number; name: string }>(
  `SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE`
);
const deleteRecipeTagsStmt = db.prepare(`DELETE FROM recipe_tags WHERE recipe_id = ?`);
const linkRecipeTagStmt = db.prepare(
  `INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (?, ?)`
);

function syncRecipeTags(recipeId: number, tagNames: string[]): void {
  deleteRecipeTagsStmt.run(recipeId);
  for (const name of tagNames) {
    const clean = name.trim();
    if (!clean) continue;
    insertTagStmt.run(clean);
    const found = findTagByNameStmt.get(clean);
    if (found) {
      linkRecipeTagStmt.run(recipeId, found.id);
    }
  }
}

export function listRecipes(): Recipe[] {
  const rows = db
    .prepare<[], RecipeRow>(`SELECT * FROM recipes ORDER BY updated_at DESC, id DESC`)
    .all();
  return rows.map(mapRowToRecipe);
}

export function getRecipeById(id: number): Recipe | null {
  const row = db.prepare<[number], RecipeRow>(`SELECT * FROM recipes WHERE id = ?`).get(id);
  return row ? mapRowToRecipe(row) : null;
}

const insertRecipeTx = db.transaction((data: RecipeInput): number => {
  const info = db
    .prepare(
      `INSERT INTO recipes (
        title, image_url, description, servings, prep_time,
        source, source_url, rating, ingredients_json, instructions_json,
        notes, youtube_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    )
    .run(
      data.title,
      data.imageUrl,
      data.description,
      data.servings,
      data.prepTime,
      data.source,
      data.sourceUrl,
      data.rating,
      JSON.stringify(data.ingredients),
      JSON.stringify(data.instructions),
      data.notes,
      data.youtubeUrl
    );
  const id = Number(info.lastInsertRowid);
  syncRecipeTags(id, data.tags);
  return id;
});

export function createRecipe(input: Partial<RecipeInput>): Recipe {
  const data = normalizeRecipeInput(input);
  if (!data.title) {
    throw new Error('A recept címe kötelező.');
  }
  const id = insertRecipeTx(data);
  const created = getRecipeById(id);
  if (!created) throw new Error('Nem sikerült elmenteni a receptet.');
  return created;
}

const updateRecipeTx = db.transaction((id: number, data: RecipeInput): boolean => {
  const info = db
    .prepare(
      `UPDATE recipes
       SET title = ?,
           image_url = ?,
           description = ?,
           servings = ?,
           prep_time = ?,
           source = ?,
           source_url = ?,
           rating = ?,
           ingredients_json = ?,
           instructions_json = ?,
           notes = ?,
           youtube_url = ?,
           version = version + 1,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .run(
      data.title,
      data.imageUrl,
      data.description,
      data.servings,
      data.prepTime,
      data.source,
      data.sourceUrl,
      data.rating,
      JSON.stringify(data.ingredients),
      JSON.stringify(data.instructions),
      data.notes,
      data.youtubeUrl,
      id
    );
  if (info.changes === 0) return false;
  syncRecipeTags(id, data.tags);
  return true;
});

export function updateRecipe(id: number, input: Partial<RecipeInput>): Recipe | null {
  const existing = getRecipeById(id);
  if (!existing) return null;
  const data = normalizeRecipeInput({ ...existing, ...input });
  if (!data.title) {
    throw new Error('A recept címe kötelező.');
  }
  updateRecipeTx(id, data);
  return getRecipeById(id);
}

export function updateRecipeRating(id: number, rating: number): Recipe | null {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  const info = db
    .prepare(`UPDATE recipes SET rating = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(clamped, id);
  if (info.changes === 0) return null;
  return getRecipeById(id);
}

export function deleteRecipe(id: number): boolean {
  const info = db.prepare(`DELETE FROM recipes WHERE id = ?`).run(id);
  return info.changes > 0;
}

export function listTags(): TagStat[] {
  return db
    .prepare<[], TagStat>(
      `SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
       FROM tags t
       LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
       GROUP BY t.id, t.name
       ORDER BY t.name COLLATE NOCASE ASC`
    )
    .all();
}

export function createTag(name: string): TagStat {
  const clean = name.trim();
  if (!clean) {
    throw new Error('A címke neve nem lehet üres.');
  }
  insertTagStmt.run(clean);
  const found = db
    .prepare<[string], TagStat>(
      `SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
       FROM tags t
       LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
       WHERE t.name = ? COLLATE NOCASE
       GROUP BY t.id, t.name`
    )
    .get(clean);
  if (!found) throw new Error('Nem sikerült létrehozni a címkét.');
  return found;
}

const renameTagTx = db.transaction((id: number, newName: string): TagStat | null => {
  const clean = newName.trim();
  if (!clean) throw new Error('A címke új neve nem lehet üres.');

  const current = db
    .prepare<[number], { id: number; name: string }>(`SELECT id, name FROM tags WHERE id = ?`)
    .get(id);
  if (!current) return null;

  const conflict = db
    .prepare<[string, number], { id: number; name: string }>(
      `SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE AND id != ?`
    )
    .get(clean, id);

  if (conflict) {
    // Merge tags cleanly when renaming onto an existing tag name
    db.prepare(
      `INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id)
       SELECT recipe_id, ? FROM recipe_tags WHERE tag_id = ?`
    ).run(conflict.id, id);
    db.prepare(`DELETE FROM tags WHERE id = ?`).run(id);
    return db
      .prepare<[number], TagStat>(
        `SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
         FROM tags t
         LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
         WHERE t.id = ?
         GROUP BY t.id, t.name`
      )
      .get(conflict.id) ?? null;
  }

  db.prepare(`UPDATE tags SET name = ? WHERE id = ?`).run(clean, id);
  return (
    db
      .prepare<[number], TagStat>(
        `SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
         FROM tags t
         LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
         WHERE t.id = ?
         GROUP BY t.id, t.name`
      )
      .get(id) ?? null
  );
});

export function renameTag(id: number, newName: string): TagStat | null {
  return renameTagTx(id, newName);
}

export function deleteTag(id: number): boolean {
  const info = db.prepare(`DELETE FROM tags WHERE id = ?`).run(id);
  return info.changes > 0;
}

export function importDatabaseBackup(
  recipes: Partial<RecipeInput>[],
  standaloneTags: string[] = [],
  mode: 'merge' | 'replace' = 'merge'
): {
  importedRecipes: number;
  importedTags: number;
  mode: 'merge' | 'replace';
  totalRecipes: number;
  totalTags: number;
} {
  let importedRecipes = 0;
  let importedTags = 0;

  const insertWithVersionStmt = db.prepare(
    `INSERT INTO recipes (
      title, image_url, description, servings, prep_time,
      source, source_url, rating, ingredients_json, instructions_json,
      notes, youtube_url, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
  );

  const runBatch = db.transaction(() => {
    if (mode === 'replace') {
      db.prepare(`DELETE FROM recipe_tags`).run();
      db.prepare(`DELETE FROM recipes`).run();
      db.prepare(`DELETE FROM tags`).run();
    }

    for (const rawTag of standaloneTags) {
      const clean = String(rawTag ?? '').trim();
      if (!clean) continue;
      const res = insertTagStmt.run(clean);
      if (res.changes > 0) importedTags++;
    }

    for (const item of recipes) {
      const normalized = normalizeRecipeInput(item);
      if (!normalized.title) continue;
      const versionRaw = Number(item.version ?? 1);
      const version =
        Number.isFinite(versionRaw) && versionRaw >= 1 ? Math.round(versionRaw) : 1;

      const info = insertWithVersionStmt.run(
        normalized.title,
        normalized.imageUrl,
        normalized.description,
        normalized.servings,
        normalized.prepTime,
        normalized.source,
        normalized.sourceUrl,
        normalized.rating,
        JSON.stringify(normalized.ingredients),
        JSON.stringify(normalized.instructions),
        normalized.notes,
        normalized.youtubeUrl,
        version
      );
      const id = Number(info.lastInsertRowid);
      syncRecipeTags(id, normalized.tags);
      importedRecipes++;
    }
  });

  runBatch();

  const totalRecipes =
    db.prepare<[], { count: number }>(`SELECT COUNT(*) AS count FROM recipes`).get()?.count ?? 0;
  const totalTags =
    db.prepare<[], { count: number }>(`SELECT COUNT(*) AS count FROM tags`).get()?.count ?? 0;

  return {
    importedRecipes,
    importedTags,
    mode,
    totalRecipes,
    totalTags,
  };
}

function seedStarterRecipes(): void {
  const existingCount = db
    .prepare<[], { count: number }>(`SELECT COUNT(*) AS count FROM recipes`)
    .get();
  if (existingCount && existingCount.count > 0) return;

  const starters: RecipeInput[] = [
    {
      title: 'Hagyományos Bogrács Gulyásleves',
      imageUrl: '/src/assets/images/recipe_gulyasleves_1796204467914.jpg',
      description:
        'Gazdag, lassan főtt marhalábszár gulyásleves házi csipetkével, édesnemes kalocsai paprikával és friss zöldségekkel.',
      servings: '6 adag',
      prepTime: '2 óra 15 perc',
      source: 'Nagymama receptfüzete',
      sourceUrl: '',
      rating: 5,
      ingredients: [
        '800 g marhalábszár, 2 cm-es kockákra vágva',
        '300 g vöröshagyma, finomra aprítva',
        '2 ek sertészsír vagy napraforgóolaj',
        '3 gerezd fokhagyma, zúzva',
        '2 ek édesnemes fűszerpaprika',
        '1 tk őrölt köménymag',
        '2 db sárgarépa, karikázva',
        '1 db fehérrépa, karikázva',
        '500 g burgonya, felkockázva',
        '1 db TV paprika és 1 db érett paradicsom',
        '2,5 l víz vagy marha alaplé',
        '2 tk só és frissen őrölt fekete bors',
        'A csipetkéhez:',
        '100 g finomliszt',
        '1 db közepes tojás',
        '1 csipet só',
      ],
      instructions: [
        'A sertészsírt egy vastag aljú lábasban vagy bográcsban felhevítjük, majd üvegesre pároljuk rajta a finomra vágott vöröshagymát.',
        'Lehúzzuk a tűzről, megszórjuk a fűszerpaprikával, elkeverjük, majd azonnal hozzáadjuk a marhahúst és 1 dl vizet, hogy a paprika ne égjen meg.',
        'Visszatesszük a tűzre, hozzáadjuk a zúzott fokhagymát, a köményt, az apróra vágott paprikát és paradicsomot, sózzuk, majd fedő alatt kis lángon 70-80 percig pörkölt alappá pároljuk.',
        'Amikor a hús már félpuha, hozzáadjuk a karikázott répákat, felöntjük 2,5 liter vízzel, és 20 percig lassan forraljuk.',
        'Közben a lisztből, tojásból és egy csipet sóból kemény tésztát gyúrunk, majd borsónyi csipetkéket csipkedünk belőle egy lisztezett tálcára.',
        'Beletesszük a kockázott burgonyát a levesbe, 10 perc múlva beleszórjuk a csipetkét is, és addig főzzük, amíg minden zöldség és tészta teljesen megpuhul. Friss petrezselyemmel és kovászos kenyérrel tálaljuk.',
      ],
      notes:
        'Másnap újramelegítve még mélyebbek az ízek. Aki szereti a csípőset, tálaláskor kínáljon mellé erős paprikakrémet vagy friss hegyes erőset.',
      tags: ['Leves', 'Magyaros', 'Marhahús', 'Vasárnapi ebéd'],
      youtubeUrl: '',
    },
    {
      title: 'Tejfölös Csirkepaprikás Házi Nokedlivel',
      imageUrl: '/src/assets/images/recipe_csirkepaprikas_1796204467482.jpg',
      description:
        'Selymes, gazdag paprikás szaftban párolt csirkecombok frissen szaggatott, puha házi galuskával.',
      servings: '4 adag',
      prepTime: '55 perc',
      source: 'Családi klasszikus',
      sourceUrl: '',
      rating: 5,
      ingredients: [
        '1 kg csirkecomb (alsó és felső vegyesen)',
        '2 fej közepes vöröshagyma, apróra vágva',
        '2 ek napraforgóolaj',
        '1,5 ek jó minőségű pirospaprika',
        '1 db zöldpaprika',
        '1 db paradicsom, hámozva',
        '2 dl tejföl (20%-os)',
        '1 ek finomliszt a habaráshoz',
        '2 dl csirke alaplé vagy víz',
        'A nokedlihez:',
        '400 g finomliszt',
        '2 db tojás',
        '2,5 dl hideg víz',
        '1 tk só',
      ],
      instructions: [
        'Az olajon aranybarnára dinszteljük a vöröshagymát. Levesszük a tűzről, elkeverjük benne a pirospaprikát, majd egy kevés vízzel felöntjük.',
        'Beletesszük a sózott csirkecombokat, a feldarabolt zöldpaprikát és paradicsomot, majd lefedve közepes lángon kb. 35 perc alatt puhára pároljuk.',
        'A tejfölt simára keverjük a liszttel és 2 evőkanál forró szafttal hőkiegyenlítjük, majd állandó keverés mellett a paprikáshoz öntjük. 5 percig lassan összeforraljuk.',
        'A nokedlihez kikeverjük a lisztet, a tojásokat, a sót és a vizet, míg lágy, szaggatható tésztát nem kapunk.',
        'Lobogó sós vízbe szaggatjuk a galuskát; amint feljönnek a víz tetejére, 1 perc múlva leszűrjük, és egy teáskanál vajjal vagy olajjal összeforgatjuk.',
      ],
      notes:
        'Ha még krémesebb mártást szeretnél, a zöldpaprikát és paradicsomot a habarás előtt turmixold össze a szaft egy részével.',
      tags: ['Főétel', 'Magyaros', 'Csirke', 'Gyors'],
      youtubeUrl: '',
    },
    {
      title: 'Kelt Tésztás Házi Kakaós Csiga',
      imageUrl: '/src/assets/images/recipe_kakaos_csiga_1796204466483.jpg',
      description:
        'Kívül enyhén karamellizált, belül foszlós, gazdagon kakaós péksütemény vaníliás tejjel meglocsolva.',
      servings: '12 db',
      prepTime: '1 óra 40 perc',
      source: 'Konyhai Pékműhely',
      sourceUrl: '',
      rating: 5,
      ingredients: [
        '500 g finomliszt (BL55)',
        '2,5 dl langyos tej',
        '25 g friss élesztő',
        '60 g kristálycukor',
        '80 g olvasztott vaj',
        '1 db tojássárgája',
        '1 csipet só',
        'A kakaós töltelékhez:',
        '60 g puha vaj',
        '50 g cukrozatlan holland kakaópor',
        '120 g porcukor',
        '1 csomag vaníliás cukor',
        '1 dl meleg tej a sütés végi locsoláshoz',
      ],
      instructions: [
        'A langyos tejben egy teáskanál cukorral felfuttatjuk a friss élesztőt (kb. 10 perc).',
        'A lisztet, a maradék cukrot, a sót, a tojássárgáját és a felfuttatott élesztőt összegyúrjuk, majd apránként beledolgozzuk az olvasztott vajat. Letakarva meleg helyen 50 percig kelesztjük.',
        'A megkelt tésztát lisztezett deszkán 40×50 cm-es téglalappá nyújtjuk, megkenjük a puha vajjal, és egyenletesen megszórjuk a kakaópor, porcukor és vaníliás cukor keverékével.',
        'A hosszabbik oldalánál feltekerjük, majd éles késsel vagy cérnával 12 egyenlő szeletre vágjuk. Sütőpapíros tepsire helyezzük, és további 20 percig pihentetjük.',
        '180 °C-ra előmelegített sütőben 18-20 percig sütjük. Amikor kivesszük, még forrón megkenjük vagy meglocsoljuk kevés vaníliás meleg tejjel, hogy pihe-puha maradjon.',
      ],
      notes:
        'A csigák tökéletesen fagyaszthatók sütés után; reggel 2 perc mikró vagy 5 perc meleg sütő után olyanok, mintha frissen sültek volna.',
      tags: ['Péksütemény', 'Reggeli', 'Desszert'],
      youtubeUrl: '',
    },
    {
      title: 'Klasszikus Somlói Galuska',
      imageUrl: '/src/assets/images/recipe_somloi_galuska_1796204469900.jpg',
      description:
        'Háromféle piskóta (vaníliás, kakaós, diós), főzött vaníliakrém, rumos cukorszirup és selymes étcsokoládé öntet.',
      servings: '8 adag',
      prepTime: '1 óra 30 perc',
      source: 'Békebeli Cukrászkönyv',
      sourceUrl: '',
      rating: 4,
      ingredients: [
        '6 db tojás (a piskótához)',
        '180 g kristálycukor',
        '180 g finomliszt',
        '2 ek holland kakaópor',
        '60 g darált dió',
        'A vaníliakrémhez:',
        '5 dl tej',
        '4 db tojássárgája',
        '100 g cukor',
        '40 g kukoricakeményítő',
        '1 db vaníliarúd kikapart magjai',
        'A sziruphoz és öntethez:',
        '1,5 dl víz és 100 g cukor',
        '0,5 dl barna rum',
        '150 g 70%-os étcsokoládé',
        '1,5 dl habtejszín + 3 dl a tálaláshoz',
      ],
      instructions: [
        'A tojásokat szétválasztjuk, a fehérjét a cukorral kemény habbá verjük, majd óvatosan beleforgatjuk a sárgájákat és a lisztet. A masszát 3 felé osztjuk: az egyik marad sima, a másodikba a kakaóport, a harmadikba a darált diót keverjük.',
        'A három vékony piskótalapot 180 °C-on egyenként 10-12 perc alatt megsütjük, majd kihűtjük.',
        'A vaníliakrémhez a tojássárgájákat a cukorral, keményítővel és kevés tejjel simára keverjük, majd a forró vaníliás tejhez öntve sűrű krémmé főzzük.',
        'A cukorszirupot felforraljuk, kihűlés után hozzáadjuk a rumot. Egy mély tálban rétegezzük a diós, kakaós és vaníliás piskótát, minden réteget meglocsolva sziruppal és megkenve a vaníliakrémmel. Egy éjszakát hűtőben pihentetjük.',
        'Tálaláskor az étcsokoládét 1,5 dl forró tejszínben felolvasztjuk, a galuskát kanállal kiszaggatjuk, meglocsoljuk a csokiöntettel, és frissen felvert tejszínhabbal, pirított dióval kínáljuk.',
      ],
      notes: 'Gyerekeknek a rum helyett narancshéjjal és kevés rumaromával készítsd el a szirupot.',
      tags: ['Desszert', 'Magyaros', 'Ünnepi'],
      youtubeUrl: '',
    },
    {
      title: 'Krémes Csicseriborsós Édesburgonya Curry',
      imageUrl: '/src/assets/images/recipe_zoldseges_curry_1796204466885.jpg',
      description:
        'Gyors, hétköznapi növényi egytálétel sült édesburgonyával, kókusztejjel, friss spenóttal és illatos jázminrizzsel.',
      servings: '4 adag',
      prepTime: '35 perc',
      source: 'Hétköznapi Konyha',
      sourceUrl: '',
      rating: 4,
      ingredients: [
        '400 g édesburgonya, 2 cm-es kockákra vágva',
        '400 g főtt csicseriborsó (1 konzerv, leöblítve)',
        '400 ml sűrű kókusztej',
        '150 g friss bébispenót',
        '1 fej vöröshagyma, finomra vágva',
        '2 gerezd fokhagyma és 2 cm friss gyömbér reszelve',
        '2 ek vörös vagy sárga curry paszta',
        '1 ek kókuszolaj',
        '1 db lime leve',
        '250 g jázminrizs a tálaláshoz',
      ],
      instructions: [
        'A jázminrizst kétszeres mennyiségű enyhén sós vízben 12 perc alatt puhára pároljuk.',
        'Egy mély serpenyőben kókuszolajon üvegesre pároljuk a hagymát, majd hozzáadjuk a fokhagymát, a friss gyömbért és a curry pasztát, 1 percig illatosra pirítjuk.',
        'Beleforgatjuk a kockázott édesburgonyát és a csicseriborsót, felöntjük a kókusztejjel és 1 dl vízzel, majd fedő alatt 15-18 percig főzzük, amíg az édesburgonya puha lesz.',
        'Levesszük a tűzről, beleforgatjuk a friss bébispenótot (a maradékhőtől azonnal összeesik), végül friss lime-lével és sóval ízesítjük.',
      ],
      notes: 'Pörkölt kesudióval és friss korianderrel megszórva még ropogósabb és frissebb.',
      tags: ['Vegetáriánus', 'Gyors', 'Főétel'],
      youtubeUrl: '',
    },
    {
      title: 'Ropogós Héjú Házi Kovászos Kenyér',
      imageUrl: '/src/assets/images/recipe_kovaszos_kenyer_1796204469285.jpg',
      description:
        'Hosszú hideg kelesztéssel készült, levegős bélzetű vidéki kovászos cipó öntöttvas lábasban sütve.',
      servings: '1 cipó (kb. 900 g)',
      prepTime: '45 perc aktív + kelesztés',
      source: 'Kovász Napló',
      sourceUrl: '',
      rating: 5,
      ingredients: [
        '450 g kenyérliszt (BL80)',
        '50 g teljes kiőrlésű rozsliszt vagy tönkölyliszt',
        '350 ml kézmeleg víz (70% hidratáció)',
        '100 g aktív, buborékos kovász',
        '10 g finom tengeri só',
      ],
      instructions: [
        'A liszteket és 330 ml vizet összekeverjük, majd 45 percig pihentetjük (autolízis).',
        'Beledolgozzuk az aktív kovászt, majd 15 perc múlva a sót a maradék 20 ml vízzel együtt.',
        'Az első 2 órában 30 percenként összesen 4 alkalommal elvégezzük a sziromhajtogatást, majd szobahőmérsékleten még 1,5-2 órát kelesztjük, míg 50%-kal megnő.',
        'Lisztezett felületen előformázzuk, 20 perc múlva feszes cipóvá formázzuk, szakajtóba tesszük, és 12-16 órára hűtőbe (4-5 °C) rakjuk.',
        'Az öntöttvas lábast 250 °C-ra előmelegítjük 40 percig. A hideg tésztát sütőpapírra borítjuk, pengével bemetsszük, fedő alatt 230 °C-on 25 percig, majd fedő nélkül 210 °C-on 20 percig sötét aranybarnára sütjük.',
      ],
      notes: 'Szeletelés előtt legalább 2 órát hagyd rácson teljesen kihűlni, különben a bélzet ragacsos marad.',
      tags: ['Kenyér', 'Péksütemény', 'Vegetáriánus'],
      youtubeUrl: '',
    },
  ];

  for (const recipe of starters) {
    createRecipe(recipe);
  }
}

seedStarterRecipes();
