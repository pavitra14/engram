/**
 * Engram's encryption on the phone (#51), through its own native module
 * (modules/engram-crypto). The key lives in Kotlin: wrapped by the Android Keystore,
 * with a copy in the person's Google Block Store so a new phone can open a backup.
 *
 * Every function here is safe to call when the module is missing (an old build, or a
 * platform without it): nothing is encrypted then, and everything reads as before.
 */
import { requireOptionalNativeModule } from 'expo';
import { strFromU8, strToU8 } from 'fflate';
import { Platform } from 'react-native';

import type { KeyState } from './crypto.logic';

type Native = {
  databaseKey: (allowNew: boolean) => Promise<string>;
  keyState: () => Promise<KeyState>;
  encryptFile: (source: string, dest: string) => Promise<number>;
  sealInPlace: (path: string) => Promise<number>;
  decryptFile: (source: string, dest: string) => Promise<void>;
  encryptBytes: (base64: string) => Promise<string>;
  decryptBytes: (base64: string) => Promise<string>;
  isEncrypted: (path: string) => boolean;
  fileHeader: (path: string, count: number) => string;
  replaceFile: (source: string, dest: string) => void;
  contentUri: (path: string) => string;
  shareUri: (path: string, mime: string) => Promise<void>;
  openUri: (path: string, mime: string) => Promise<void>;
};

let cached: Native | null | undefined;

/** The native module, or null when this build has none. */
export function cipher(): Native | null {
  if (cached !== undefined) return cached;
  try {
    cached = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('EngramCrypto') : null;
  } catch {
    cached = null;
  }
  return cached;
}

/** Whether this build encrypts notes on the phone. */
export const canEncrypt = (): boolean => cipher() !== null;

/** Whether a file starts with Engram's encrypted-file header. False when it can't tell. */
export function isEncryptedFile(path: string | null | undefined): boolean {
  const c = cipher();
  if (!c || !path) return false;
  try {
    return c.isEncrypted(path);
  } catch {
    return false;
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Bytes sealed with the files key, as base64 to write to a file. Null without the module. */
export async function sealBytes(bytes: Uint8Array): Promise<string | null> {
  const c = cipher();
  if (!c) return null;
  return c.encryptBytes(toBase64(bytes));
}

/** The bytes that `sealBytes` sealed. Throws when they can't be opened. */
export async function openBytes(sealed: string): Promise<Uint8Array> {
  const c = cipher();
  if (!c) throw new Error('No encryption in this build');
  return fromBase64(await c.decryptBytes(sealed));
}

/** Text sealed with the files key, as base64 to write to a file. Null without the module. */
export async function sealText(text: string): Promise<string | null> {
  const c = cipher();
  if (!c) return null;
  return c.encryptBytes(toBase64(strToU8(text)));
}

/** The text in base64 that `sealText` made. Throws when it can't be opened. */
export async function openText(sealed: string): Promise<string> {
  const c = cipher();
  if (!c) throw new Error('No encryption in this build');
  return strFromU8(fromBase64(await c.decryptBytes(sealed)));
}

/**
 * Whether this phone has its key, or can get it from Block Store, right now. Never makes
 * a new one. Tells "the key isn't here yet" apart from "this was sealed with another key".
 */
export async function keyReachable(): Promise<boolean> {
  const c = cipher();
  if (!c) return false;
  try {
    await c.databaseKey(false);
    return true;
  } catch {
    return false;
  }
}
