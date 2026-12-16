import * as ImagePicker from 'expo-image-picker';
import { type ReactNode, type RefObject, useState } from 'react';

import { importMedia } from '@/lib/capture';
import { TEMPLATES } from '@/lib/habits';
import { fitPicture } from '@/lib/pictures.logic';
import { templateBody } from '@/lib/slash.logic';
import { showToast } from '@/lib/toast';

import { ActionSheet, type SheetOption } from './ActionSheet';
import type { NoteEditorHandle } from './NoteEditor';

/**
 * The blocks a note's body takes that the editor can't make on its own: a
 * picture from the camera or the gallery, a template, and (through `onTable`)
 * a table under the body. Returns the handler for EditorTools and the sheet to draw.
 */
export function useBodyBlocks({
  editor,
  onTable,
  onPicture,
}: {
  editor: RefObject<NoteEditorHandle | null>;
  onTable: () => void;
  /** After a picture is in the body, with its file in Engram's own storage. */
  onPicture?: (uri: string) => void;
}): { onBlock: (kind: 'table' | 'picture' | 'template') => void; sheet: ReactNode } {
  const [menu, setMenu] = useState<'picture' | 'template' | null>(null);

  const put = async (from: 'camera' | 'gallery') => {
    try {
      if (from === 'camera') {
        const may = await ImagePicker.requestCameraPermissionsAsync();
        if (!may.granted) {
          showToast('Camera access is off. Turn it on in system settings.');
          return;
        }
      }
      const picked =
        from === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const a = picked.canceled ? null : picked.assets[0];
      if (!a) return;
      // Kept encrypted like any of the note's files (#65); the editor reads it through the app's provider.
      const uri = await importMedia(a.uri, a.mimeType ?? 'image/jpeg', 'jpg', a.fileName ?? undefined);
      const size = fitPicture(a.width, a.height);
      editor.current?.insertImage(uri, size.width, size.height);
      onPicture?.(uri);
    } catch (e) {
      showToast(`The picture could not be added. ${e instanceof Error ? e.message : ''}`.trim());
    }
  };

  const options: SheetOption[] =
    menu === 'picture'
      ? [
          { label: 'Take a picture', icon: 'camera', onPress: () => void put('camera') },
          { label: 'Choose from your pictures', icon: 'image', onPress: () => void put('gallery') },
        ]
      : menu === 'template'
        ? TEMPLATES.map((t) => ({
            label: t.name,
            icon: 'layout' as const,
            onPress: () =>
              void editor.current?.clearSlash(templateBody(t.html)).then((ok) => {
                if (!ok) showToast('The template could not be put in here.');
              }),
          }))
        : [];

  return {
    onBlock: (kind) => {
      if (kind === 'table') onTable();
      else setMenu(kind);
    },
    sheet: <ActionSheet visible={menu !== null} title={menu === 'picture' ? 'Add a picture' : 'Start from a template'} options={options} onClose={() => setMenu(null)} />,
  };
}
