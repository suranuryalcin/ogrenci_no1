const KEY_ANSWERS = 'omr_key_answers';
const RESULTS = 'omr_results';

export function saveKey(answers) {
  localStorage.setItem(KEY_ANSWERS, JSON.stringify(answers));
  console.log('[storage] Anahtar kaydedildi:', answers);
}

export function getKey() {
  const raw = localStorage.getItem(KEY_ANSWERS);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    console.log('[storage] Anahtar okundu:', parsed);
    return parsed;
  } catch (e) {
    console.error('[storage] Anahtar parse hatası:', e);
    return null;
  }
}

export function deleteKey() {
  localStorage.removeItem(KEY_ANSWERS);
  console.log('[storage] Anahtar silindi');
}

export function getResults() {
  const raw = localStorage.getItem(RESULTS);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch (e) {
    console.error('[storage] Sonuçlar parse hatası:', e);
    return [];
  }
}

export function saveResult(result) {
  const list = getResults();
  list.push(result);
  localStorage.setItem(RESULTS, JSON.stringify(list));
  console.log('[storage] Sonuç kaydedildi:', result);
}

export function clearResults() {
  localStorage.removeItem(RESULTS);
  console.log('[storage] Sonuçlar silindi');
}