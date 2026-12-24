import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui';
import { useDb } from '@/db/provider';
import { chooseBackupFolder, exportFullBackup, hideBackupWarning, useBackupWarning } from '@/lib/backup';
import { showToast } from '@/lib/toast';
import { count, M } from '@/lib/usage';
import { font, type, useTheme } from '@/theme';

/**
 * Shown on Today when a backup the person has on is no longer being made (#76), with the
 * one tap that puts it right. "Not now" hides it for a while.
 */
export function BackupNotice() {
  const db = useDb();
  const { c } = useTheme();
  const warning = useBackupWarning(db);
  const [busy, setBusy] = useState(false);
  if (!warning) return null;

  const fix = async () => {
    setBusy(true);
    try {
      if (warning.kind === 'weekly') {
        if (await chooseBackupFolder(db)) showToast('Backup written. A new one is written each week.');
      } else {
        const r = await exportFullBackup(db);
        count(M.backupExport);
        await hideBackupWarning(db, 'google');
        showToast(`Backup created with ${r.thoughts} thoughts and ${r.files} files.`);
      }
    } catch (e) {
      console.log('engram: backup from Today failed', e instanceof Error ? e.message : String(e));
      showToast(warning.kind === 'weekly' ? 'Engram could not write there. Try another folder.' : 'The backup could not be made. Try again from Settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Text style={[type.meta, { color: c.soft }]}>Backup</Text>
      <Text style={{ fontFamily: font.serifMedium, fontSize: 21, lineHeight: 27, color: c.ink }}>{warning.title}</Text>
      <Text style={[type.small, { color: c.soft }]}>{warning.body}</Text>
      <View style={styles.row}>
        <Button title={warning.kind === 'weekly' ? 'Choose a folder' : 'Make a full backup'} tone="solid" disabled={busy} onPress={() => void fix()} />
        <Button title="Not now" onPress={() => void hideBackupWarning(db, warning.kind)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, padding: 18, borderRadius: 20, borderWidth: 1, gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
});
