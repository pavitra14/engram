import { Feather } from '@expo/vector-icons';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { type, useTheme } from '@/theme';

/**
 * Stands where a note's picture or recording would be when the file isn't on this phone:
 * a new phone that read its notes in from the Google backup snapshot (#50), which carries
 * words only. A full backup imported later puts the file back.
 */
export function MissingMedia({ kind, compact = false, style }: { kind: string; compact?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const what = kind === 'voice' ? 'recording' : kind === 'image' ? 'picture' : 'file';
  return (
    <View
      style={[styles.tile, compact ? styles.compact : null, { backgroundColor: c.surface }, style]}
      accessible
      accessibilityLabel={`The ${what} is not on this phone`}
    >
      <Feather name="cloud-off" size={compact ? 18 : 22} color={c.soft} />
      {compact ? null : (
        <Text style={[type.small, styles.text, { color: c.soft }]}>
          The {what} is not on this phone. Import a full backup to bring it back.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16, borderRadius: 20 },
  compact: { padding: 0, gap: 0 },
  text: { textAlign: 'center' },
});
