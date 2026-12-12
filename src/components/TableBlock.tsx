import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { addColumn, addRow, deleteColumn, deleteRow, deleteTable, type NoteTable, setCell } from '@/lib/tables.logic';
import { font, type, useTheme } from '@/theme';

import { ActionSheet, type SheetOption } from './ActionSheet';

const CELL_W = 132;

/**
 * The tables inside a note, drawn under its body. Tap a cell to edit it; hold
 * a cell for rows and columns. Every change goes straight to `onChange`.
 */
export function TableBlock({ tables, onChange }: { tables: NoteTable[]; onChange: (next: NoteTable[]) => void }) {
  const { c } = useTheme();
  const [held, setHeld] = useState<{ id: string; r: number; col: number } | null>(null);
  if (tables.length === 0) return null;

  const options: SheetOption[] = held
    ? [
        { label: 'Add a row below', icon: 'plus', onPress: () => onChange(addRow(tables, held.id, held.r)) },
        { label: 'Add a column to the right', icon: 'plus', onPress: () => onChange(addColumn(tables, held.id, held.col)) },
        { label: 'Delete this row', icon: 'minus', onPress: () => onChange(deleteRow(tables, held.id, held.r)) },
        { label: 'Delete this column', icon: 'minus', onPress: () => onChange(deleteColumn(tables, held.id, held.col)) },
        { label: 'Delete the table', icon: 'trash-2', danger: true, onPress: () => onChange(deleteTable(tables, held.id)) },
      ]
    : [];

  return (
    <View style={{ gap: 16 }}>
      {tables.map((t, ti) => (
        <View key={t.id} style={{ gap: 6 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={[styles.grid, { borderColor: c.line }]} accessibilityLabel={`Table ${ti + 1}, ${t.rows.length} rows`}>
              {t.rows.map((row, r) => (
                <View key={r} style={[styles.row, { borderTopColor: c.line, borderTopWidth: r === 0 ? 0 : StyleSheet.hairlineWidth, backgroundColor: r === 0 ? c.surface : 'transparent' }]}>
                  {row.map((cell, col) => (
                    <Pressable
                      key={col}
                      onLongPress={() => setHeld({ id: t.id, r, col })}
                      delayLongPress={350}
                      style={[styles.cell, { borderLeftColor: c.line, borderLeftWidth: col === 0 ? 0 : StyleSheet.hairlineWidth }]}>
                      <TextInput
                        value={cell}
                        onChangeText={(v) => onChange(setCell(tables, t.id, r, col, v))}
                        multiline
                        scrollEnabled={false}
                        placeholder={r === 0 ? 'Heading' : ''}
                        placeholderTextColor={c.faint}
                        accessibilityLabel={`Row ${r + 1}, column ${col + 1}`}
                        selectionColor={c.accent}
                        style={[type.small, styles.input, { color: c.ink, fontFamily: r === 0 ? font.semibold : undefined }]}
                      />
                    </Pressable>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => onChange(addRow(tables, t.id))} hitSlop={8} style={styles.action}>
              <Feather name="plus" size={16} color={c.accent} />
              <Text style={[type.smallStrong, { color: c.accent, fontFamily: font.semibold }]}>Add a row</Text>
            </Pressable>
            <Text style={[type.meta, { color: c.soft }]}>Hold a cell for more</Text>
          </View>
        </View>
      ))}
      <ActionSheet visible={held !== null} title="Table" options={options} onClose={() => setHeld(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  cell: { width: CELL_W, minHeight: 48, justifyContent: 'center' },
  input: { paddingHorizontal: 10, paddingVertical: 10, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48 },
});
