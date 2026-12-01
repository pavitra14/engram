import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

/**
 * Selecting several thoughts at once. One selection exists at a time; the screen
 * in front says which thoughts it lists (for "Select all") and the selection is
 * cleared when that screen loses focus.
 */
export type Selection = { active: boolean; ids: string[]; visible: string[] };

let state: Selection = { active: false, ids: [], visible: [] };
const listeners = new Set<() => void>();
const set = (next: Partial<Selection>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

export const startSelection = (id: string) => set({ active: true, ids: [id] });
export const clearSelection = () => {
  if (state.active || state.ids.length) set({ active: false, ids: [] });
};
export const toggleSelected = (id: string) => {
  const ids = state.ids.includes(id) ? state.ids.filter((x) => x !== id) : [...state.ids, id];
  set({ ids, active: true });
};
export const selectAll = () => set({ active: true, ids: [...state.visible] });

export function useSelection(): Selection {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
    () => state,
  );
}

/** Called by a list screen with the ids it shows. The selection does not survive leaving the screen. */
export function useSelectableList(ids: string[]): void {
  const key = useMemo(() => ids.join(','), [ids]);
  useFocusEffect(
    useCallback(() => {
      set({ visible: key ? key.split(',') : [] });
      return () => {
        set({ active: false, ids: [], visible: [] });
      };
    }, [key]),
  );
}
