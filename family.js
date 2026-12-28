import { createClient } from '@supabase/supabase-js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint,
  CapacitorBarcodeScannerCameraDirection, CapacitorBarcodeScannerScanOrientation,
  CapacitorBarcodeScannerAndroidScanningLibrary
} from '@capacitor/barcode-scanner';

const url = 'https://zsucxqomqhvxtbcapjgn.supabase.co';
const key = 'sb_publishable_Nkk2bdzgeSku-f9Ut3-qIg_CoQctx58';
const diaryStore = registerPlugin('DiaryStore');
const backupFiles = registerPlugin('BackupFiles');
const client = createClient(url, key, {
  auth: { detectSessionInUrl: false, storageKey: 'kbzhu-family-auth' },
  global: { fetch: async (input, init) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, 15000);
    init?.signal?.addEventListener('abort', abort, { once: true });
    if (init?.signal?.aborted) abort();
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      init?.signal?.removeEventListener('abort', abort);
    }
  } }
});

export const tables = {
  entries: ['user_id', 'id'],
  days: ['user_id', 'entry_date'],
  goals: ['user_id'],
  templates: ['user_id', 'id'],
  products: ['id']
};
const table = name => client.from('kbzhu_' + name);
const rowKey = (name, row) => JSON.stringify(tables[name].map(k => row[k]));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function list(query, order) {
  const pageSize = 500;
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    let request = query();
    for (const column of order) request = request.order(column);
    const page = checked(await request.range(start, start + pageSize - 1));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

const macros = (item, digits = 4) => ({
  kcal: Number(Number(item.k).toFixed(digits)),
  protein: Number(Number(item.p).toFixed(digits)),
  fat: Number(Number(item.f).toFixed(digits)),
  carbs: Number(Number(item.c).toFixed(digits))
});
const localMacros = row => ({ k: Number(row.kcal), p: Number(row.protein), f: Number(row.fat), c: Number(row.carbs) });

function serialize(data, member) {
  const user_id = member.user_id;
  return {
    entries: data.entries.map(e => ({
      user_id, id: e.id, entry_date: e.date, meal: e.meal, name: e.name,
      grams: Number(e.g.toFixed(4)), ...macros(e)
    })),
    days: Object.entries(data.days).map(([entry_date, day]) => ({
      user_id, entry_date, water_ml: day.water ?? null,
      weight_kg: day.weight ?? null, note: day.note || null
    })),
    goals: data.cloudGoals ? [{ user_id, ...macros(data.norms, 2), water_ml: data.norms.w }] : [],
    templates: data.templates.map(t => ({ user_id, id: t.id, name: t.name, items: t.items })),
    products: data.products.map(p => ({
      id: p.syncId, family_id: member.family_id, name: p.name, ...macros(p),
      barcode: p.barcode || null, units: p.units || [], is_recipe: !!p.recipe,
      ingredients: p.recipe ? p.ingredients ?? null : null,
      cooked_grams: p.recipe ? p.cookedGrams ?? null : null,
      servings: p.recipe ? p.servings ?? null : null
    }))
  };
}

function fromRows(data, rows) {
  const favs = new Set(data.products.filter(p => p.fav).map(p => p.syncId));
  const goal = rows.goals[0];
  return {
    ...data,
    cloudGoals: !!goal,
    norms: goal ? { ...localMacros(goal), w: Number(goal.water_ml) } : data.norms,
    entries: rows.entries.map(e => ({
      id: e.id, date: e.entry_date, meal: e.meal, name: e.name,
      g: Number(e.grams), ...localMacros(e)
    })),
    days: Object.fromEntries(rows.days.map(d => [d.entry_date, {
      water: d.water_ml === null ? undefined : Number(d.water_ml),
      weight: d.weight_kg === null ? undefined : Number(d.weight_kg),
      note: d.note ?? undefined
    }])),
    templates: rows.templates.map(t => ({ id: t.id, name: t.name, items: t.items })),
    products: rows.products.map(p => ({
      syncId: p.id, name: p.name, ...localMacros(p), units: p.units,
      barcode: p.barcode || '', fav: favs.has(p.id), recipe: p.is_recipe,
      ingredients: p.ingredients, cookedGrams: p.cooked_grams, servings: p.servings
    }))
  };
}

function changes(name, before, after) {
  const old = new Map(before.map(row => [rowKey(name, row), row]));
  const updates = [];
  for (const row of after) {
    const id = rowKey(name, row);
    if (!same(old.get(id), row)) updates.push(row);
    old.delete(id);
  }
  return { updates, deletes: [...old.values()] };
}

function overlay(name, remote, delta) {
  const rows = new Map(remote.map(row => [rowKey(name, row), row]));
  for (const row of delta.deletes) rows.delete(rowKey(name, row));
  for (const row of delta.updates) rows.set(rowKey(name, row), row);
  return [...rows.values()];
}

async function readFamily(userId) {
  const results = await Promise.all([
    list(() => table('members').select('user_id,family_id,display_name,slot'), ['slot']),
    ...Object.keys(tables).map(name => list(() => {
      const query = table(name).select('*');
      return name === 'templates' ? query.eq('user_id', userId) : query;
    }, tables[name]))
  ]);
  const [members, entries, days, goals, templates, products] = results;
  const member = members.find(row => row.user_id === userId);
  if (!member) throw new Error('Этот аккаунт ещё не привязан к семье');
  const own = rows => rows.filter(row => row.user_id === userId);
  const partner = rows => rows.filter(row => row.user_id !== userId);
  return {
    member, members,
    rows: { entries: own(entries), days: own(days), goals: own(goals), templates, products },
    partner: { entries: partner(entries), days: partner(days), goals: partner(goals) }
  };
}

function selectRow(name, query, row) {
  for (const column of tables[name]) query = query.eq(column, row[column]);
  return query;
}

const productName = row => row.name.trim().toLowerCase();

async function pushChanges(before, after, remote) {
  for (const name of Object.keys(tables)) {
    const delta = changes(name, before[name], after[name]);
    const server = new Map(remote[name].map(row => [rowKey(name, row), row]));
    for (const row of delta.deletes) {
      checked(await selectRow(name, table(name).delete(), row));
      server.delete(rowKey(name, row));
    }

    if (name !== 'products') {
      for (let i = 0; i < delta.updates.length; i += 100) {
        checked(await table(name).upsert(delta.updates.slice(i, i + 100), {
          onConflict: tables[name].join(',')
        }));
      }
      continue;
    }

    const serverByName = new Map([...server.values()].map(row => [productName(row), row]));
    const inserts = [];
    for (const row of delta.updates) {
      const matchingId = server.get(rowKey(name, row));
      const matchingName = serverByName.get(productName(row));
      if (!matchingId && matchingName) continue; // Preserve a shared product during backup import.
      const { id, family_id, ...fields } = row;
      if (matchingId) checked(await table(name).update(fields).eq('id', id));
      else inserts.push(row);
    }
    for (let i = 0; i < inserts.length; i += 100) {
      checked(await table(name).insert(inserts.slice(i, i + 100)));
    }
  }
}

function ensureProductIds(data) {
  for (const product of data.products) {
    if (!product.syncId) product.syncId = crypto.randomUUID();
  }
}

window.KbzhuPlatform = {
  native: Capacitor.isNativePlatform(),
  store: Capacitor.isNativePlatform() ? {
    async read(key) {
      const result = await diaryStore.read({ key });
      return result.value ? JSON.parse(result.value) : null;
    },
    write: (key, data) => diaryStore.write({ key, value: JSON.stringify(data) })
  } : null,
  saveFile: params => backupFiles.save(params),
  async scan() {
    const result = await CapacitorBarcodeScanner.scanBarcode({
      hint: CapacitorBarcodeScannerTypeHint.ALL,
      cameraDirection: CapacitorBarcodeScannerCameraDirection.BACK,
      scanOrientation: CapacitorBarcodeScannerScanOrientation.PORTRAIT,
      scanInstructions: 'Наведите камеру на штрихкод',
      android: { scanningLibrary: CapacitorBarcodeScannerAndroidScanningLibrary.ZXING }
    });
    return result.ScanResult;
  }
};

window.KbzhuFamily = {
  ensureProductIds,
  fromRows,
  serialize,
  readFamily,
  pushChanges,
  rebase(data, member, snapshot, networkRows) {
    const current = serialize(data, member);
    const rows = Object.fromEntries(Object.keys(tables).map(name => [
      name, overlay(name, networkRows[name], changes(name, snapshot[name], current[name]))
    ]));
    return fromRows(data, rows);
  },
  async session() {
    return checked(await client.auth.getSession()).session;
  },
  async signIn(email, password) {
    return checked(await client.auth.signInWithPassword({ email, password })).session;
  },
  async signOut() {
    checked(await client.auth.signOut({ scope: 'local' }));
  }
};
