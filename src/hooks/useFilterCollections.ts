import { useCallback, useMemo, useState } from 'react';
import { FILTERS_BY_ID } from '../filters/registry';

const FAVORITES_KEY = 'booth:favorites:v1';
const RECENT_KEY = 'booth:recent:v1';
const MAX_RECENT = 12;

function readValidatedIds(key: string, maxItems?: number): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      if (!(item in FILTERS_BY_ID)) continue;
      if (seen.has(item)) continue;
      seen.add(item);
      valid.push(item);
      if (maxItems && valid.length >= maxItems) break;
    }
    return valid;
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Gracefully ignore storage quota / private-browsing errors
  }
}

export function useFilterCollections() {
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    readValidatedIds(FAVORITES_KEY)
  );
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    readValidatedIds(RECENT_KEY, MAX_RECENT)
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback((id: string) => favoriteSet.has(id), [favoriteSet]);

  const toggleFavorite = useCallback((id: string) => {
    if (!(id in FILTERS_BY_ID)) return;
    setFavoriteIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((item) => item !== id) : [id, ...prev];
      writeIds(FAVORITES_KEY, next);
      return next;
    });
  }, []);

  const recordRecent = useCallback((id: string) => {
    if (!(id in FILTERS_BY_ID)) return;
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((item) => item !== id)].slice(0, MAX_RECENT);
      writeIds(RECENT_KEY, next);
      return next;
    });
  }, []);

  const clearRecent = useCallback(() => {
    setRecentIds([]);
    writeIds(RECENT_KEY, []);
  }, []);

  return {
    favoriteIds,
    recentIds,
    isFavorite,
    toggleFavorite,
    recordRecent,
    clearRecent,
  };
}
