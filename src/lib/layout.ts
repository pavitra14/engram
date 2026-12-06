import { useWindowDimensions } from 'react-native';

/**
 * The widest the app's content gets, in dp. Engram is designed for phones held
 * upright; in landscape, on a foldable or in a wide window, screens keep a phone's
 * reading width and sit centred instead of stretching text across the screen.
 * The map and the full-screen picture use the whole window.
 */
export const MAX_CONTENT = 640;

/** The width screens lay out for: the window's width, capped at MAX_CONTENT. */
export function useContentWidth(): number {
  return Math.min(useWindowDimensions().width, MAX_CONTENT);
}

/** The style that centres a screen's content at MAX_CONTENT. */
export const centred = { width: '100%', maxWidth: MAX_CONTENT, alignSelf: 'center' } as const;
