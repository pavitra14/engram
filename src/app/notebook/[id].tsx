import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { CAPTURE_BAR_SPACE, CaptureBar } from '@/components/CaptureBar';
import { Entry } from '@/components/Entry';
import { Header, RoundButton } from '@/components/ui';
import { useDb } from '@/db/provider';
import { placement, useBrain } from '@/lib/brain';
import { captureNotebook, deleteNotebookKeepNotes, setCaptureNotebook, useNotebooks } from '@/lib/notebooks';
import { useSelectableList } from '@/lib/selection';
import { type, useTheme } from '@/theme';

/** One notebook's notes, newest first. What you write here goes into this notebook. */
export default function NotebookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDb();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const brain = useBrain(db);
  const books = useNotebooks(db, { archived: true });
  const book = books?.find((b) => b.id === id) ?? null;
  const thoughts = useMemo(() => (brain?.thoughts ?? []).filter((t) => t.notebook_id === id), [brain, id]);
  useSelectableList(useMemo(() => thoughts.map((t) => t.id), [thoughts]));
  const [menu, setMenu] = useState(false);

  // New notes made while this screen is open (here, or on voice or compose opened from it) go into it.
  useEffect(() => {
    const before = captureNotebook();
    setCaptureNotebook(id);
    return () => setCaptureNotebook(before === id ? null : before);
  }, [id]);

  const missing = books !== null && !book;
  const options: SheetOption[] = [
    { label: 'Rename, recolour or reorder', icon: 'edit-2', onPress: () => router.push('/notebooks') },
    {
      label: 'Delete this notebook (notes move to Inbox)',
      icon: 'trash-2',
      danger: true,
      onPress: () => {
        void deleteNotebookKeepNotes(db, id);
        router.back();
      },
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={thoughts}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + CAPTURE_BAR_SPACE + 40 }}
        ListHeaderComponent={
          <View style={{ paddingBottom: 6 }}>
            <Header
              title={missing ? 'This notebook is gone' : (book?.name ?? '')}
              back="Notebooks"
              sub={book ? `${thoughts.length} ${thoughts.length === 1 ? 'note' : 'notes'}${book.archived_at ? ', archived' : ''}` : undefined}>
              {book ? <RoundButton icon="more-horizontal" label="Rename or delete this notebook" onPress={() => setMenu(true)} /> : null}
            </Header>
          </View>
        }
        renderItem={({ item, index }) => (
          <Entry
            thought={item}
            sub={brain ? placement(brain, item) : undefined}
            divider={index < thoughts.length - 1}
            onPress={() => router.push({ pathname: '/thought/[id]', params: { id: item.id } })}
          />
        )}
        ListEmptyComponent={
          brain && book ? (
            <Text style={[type.body, { color: c.soft, paddingHorizontal: 24, paddingTop: 16 }]}>
              Nothing here yet. Write below and it lands in {book.name}, or hold a note anywhere and choose Move to notebook.
            </Text>
          ) : undefined
        }
      />
      <CaptureBar />
      <ActionSheet visible={menu} title={book?.name} options={options} onClose={() => setMenu(false)} />
    </View>
  );
}
