import { useEffect } from 'react';
import { Linking, View } from 'react-native';
import type { WidgetConfigurationScreenProps } from 'react-native-android-widget';

import { drawNoteWidget, readWidgetData } from './snapshot';

/**
 * What Android opens when a note widget is put on the home screen, or changed from its
 * long-press menu. It hands over to Engram's own screen (src/app/widget.tsx), which has
 * the database, the theme and app lock around it, and accepts the widget at once:
 * leaving without choosing keeps a widget that says "Tap to pick a note or a notebook".
 */
export function ConfigureWidget({ widgetInfo, renderWidget, setResult }: WidgetConfigurationScreenProps) {
  useEffect(() => {
    void (async () => {
      try {
        renderWidget(drawNoteWidget(await readWidgetData(), widgetInfo));
      } catch (e) {
        console.log('engram: widget not drawn', e instanceof Error ? e.message : String(e));
      }
      // Accepted before Engram opens: the answer goes to whichever screen is in front, and
      // once Engram is, this one would never close and Android would drop the widget.
      setResult('ok');
      Linking.openURL(`engram://widget?number=${widgetInfo.widgetId}`).catch((e) =>
        console.log('engram: widget screen not opened', e instanceof Error ? e.message : String(e)),
      );
    })();
    // Android gives this screen one widget, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <View />;
}
