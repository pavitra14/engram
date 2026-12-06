import { router } from 'expo-router';

import { useDb } from '@/db/provider';
import { moveToNotebook, useNotebooks } from '@/lib/notebooks';

import { ActionSheet, type SheetOption } from './ActionSheet';

/**
 * "Move to notebook": Inbox, then every notebook, then a way to make or manage them.
 * `current` is the notebook the notes are in now, if they share one; it gets a tick.
 */
export function NotebookSheet({ ids, current, visible, onClose }: { ids: string[]; current?: string | null; visible: boolean; onClose: () => void }) {
  const db = useDb();
  const books = useNotebooks(db) ?? [];
  const known = current && books.some((b) => b.id === current) ? current : null;
  const options: SheetOption[] = [
    { label: 'Inbox', icon: known === null ? 'check' : 'inbox', onPress: () => void moveToNotebook(db, ids, null) },
    ...books.map((b) => ({ label: b.name, icon: b.id === known ? ('check' as const) : ('book' as const), onPress: () => void moveToNotebook(db, ids, b) })),
    { label: books.length ? 'New or manage notebooks' : 'Make a notebook', icon: 'plus' as const, onPress: () => router.push({ pathname: '/notebooks', params: { move: ids.join(',') } }) },
  ];
  return <ActionSheet visible={visible} title={ids.length > 1 ? `Move ${ids.length} notes to` : 'Move to notebook'} options={options} onClose={onClose} />;
}
