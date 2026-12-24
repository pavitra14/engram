/**
 * "Report a problem" and "Rate Engram" (#75). Both only open another app; Engram sends
 * nothing by itself, and the person sees the whole email before it goes.
 */
import Constants from 'expo-constants';
import { Alert, Linking, Platform } from 'react-native';

import { CONTACT, PLAY_APP, PLAY_PAGE, reportUrl, type Versions } from './feedback.logic';

function versions(): Versions {
  const release = Platform.OS === 'android' ? Platform.constants.Release : null;
  return { app: Constants.expoConfig?.version ?? '?', android: release, api: Platform.Version };
}

/** Opens an email to Engram with the two versions filled in. With no mail app, shows the address instead. */
export async function reportProblem(details?: string): Promise<void> {
  try {
    await Linking.openURL(reportUrl(versions(), details));
  } catch {
    Alert.alert('No email app found', `Write to ${CONTACT} from anywhere, and say which version you have: Engram ${versions().app}.`);
  }
}

/** Opens Engram in the Play Store app, or its page in the browser when Play is not on the phone. */
export async function rateEngram(): Promise<void> {
  try {
    await Linking.openURL(PLAY_APP);
  } catch {
    await Linking.openURL(PLAY_PAGE).catch(() => Alert.alert('Google Play could not be opened', PLAY_PAGE));
  }
}
