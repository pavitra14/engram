#!/usr/bin/env node
/**
 * Google Play uploads for the release workflow (docs/PLAY.md, "Uploading from CI").
 * Plain Node 22, no packages: the service account key signs a token with node:crypto.
 *
 *   node scripts/play.mjs notes                 check docs/whatsnew.txt and print it per language
 *   node scripts/play.mjs check                 sign in, list the tracks and their version codes,
 *                                               then throw the edit away (publishes nothing)
 *   node scripts/play.mjs upload <aab> <track> <name>
 *                                               upload a bundle to a track with the notes
 *
 * The key is read from the PLAY_SERVICE_ACCOUNT_JSON environment variable (a repository secret).
 */
import { createSign } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';

const PACKAGE = 'dev.pavitra.engram';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
const NOTES_FILE = 'docs/whatsnew.txt';
const NOTES_LIMIT = 500;

/** Reads docs/whatsnew.txt, written the way Play Console takes pasted notes: <en-US> … </en-US>. */
export function parseNotes(text) {
  const notes = [];
  const re = /<([a-z]{2,3}(?:-[A-Za-z0-9]+)*)>\s*([\s\S]*?)\s*<\/\1>/g;
  for (let m = re.exec(text); m; m = re.exec(text)) notes.push({ language: m[1], text: m[2] });
  if (!notes.length) throw new Error(`${NOTES_FILE} has no notes: wrap them in <en-US> and </en-US>.`);
  for (const n of notes) {
    const length = [...n.text].length;
    if (length > NOTES_LIMIT) throw new Error(`${NOTES_FILE}: the ${n.language} notes are ${length} characters; Play allows ${NOTES_LIMIT}.`);
    if (!length) throw new Error(`${NOTES_FILE}: the ${n.language} notes are empty.`);
  }
  return notes;
}

function b64url(data) {
  return Buffer.from(data).toString('base64url');
}

async function token() {
  const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('PLAY_SERVICE_ACCOUNT_JSON is not set.');
  let key;
  try {
    key = JSON.parse(raw);
  } catch {
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the whole downloaded key file into the secret.');
  }
  if (key.type !== 'service_account' || !key.private_key || !key.client_email) {
    throw new Error(`PLAY_SERVICE_ACCOUNT_JSON is a "${key.type}" key; Play needs a service account key (type "service_account").`);
  }
  console.log(`Signing in as ${key.client_email}`);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signature = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(key.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${signature}` }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google refused the key: ${body.error_description || body.error || res.status}`);
  return body.access_token;
}

function client(access) {
  return async function call(method, url, { json, body, type, query } = {}) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
    const res = await fetch(u, {
      method,
      headers: { authorization: `Bearer ${access}`, ...(json ? { 'content-type': 'application/json' } : type ? { 'content-type': type } : {}) },
      body: json ? JSON.stringify(json) : body,
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try { message = JSON.parse(text).error.message; } catch { /* keep the raw text */ }
      const err = new Error(`${method} ${u.pathname.replace(/^.*\/applications\//, '')}: ${res.status} ${message}`);
      err.status = res.status;
      err.apiMessage = message;
      throw err;
    }
    return text ? JSON.parse(text) : {};
  };
}

async function listTracks(call, edit) {
  const { tracks = [] } = await call('GET', `${API}/edits/${edit}/tracks`);
  return tracks;
}

function describe(tracks) {
  for (const t of tracks) {
    const releases = (t.releases || []).map((r) => `${r.name || '(no name)'} [${r.status}] codes ${(r.versionCodes || []).join(', ') || 'none'}`);
    console.log(`  ${t.track}: ${releases.join('; ') || 'no releases'}`);
  }
}

async function check() {
  const notes = parseNotes(readFileSync(NOTES_FILE, 'utf8'));
  console.log(`Notes: ${notes.map((n) => `${n.language} (${[...n.text].length} characters)`).join(', ')}`);
  const call = client(await token());
  const { id } = await call('POST', `${API}/edits`);
  try {
    const details = await call('GET', `${API}/edits/${id}/details`);
    console.log(`Play answered for ${PACKAGE} (default language ${details.defaultLanguage || 'unknown'}).`);
    console.log('Tracks:');
    describe(await listTracks(call, id));
  } finally {
    await call('DELETE', `${API}/edits/${id}`);
    console.log('The edit was thrown away; nothing was changed on Play.');
  }
}

async function upload(aab, track, name) {
  if (!aab || !track || !name) throw new Error('Usage: play.mjs upload <aab> <track> <release name>');
  const notes = parseNotes(readFileSync(NOTES_FILE, 'utf8'));
  const call = client(await token());
  const { id } = await call('POST', `${API}/edits`);
  let committed = false;
  try {
    const tracks = await listTracks(call, id);
    if (!tracks.some((t) => t.track === track)) {
      throw new Error(`Play has no track "${track}". Tracks: ${tracks.map((t) => t.track).join(', ')}. Set the repository variable PLAY_TRACK.`);
    }
    console.log(`Uploading ${aab}…`);
    const bundle = await call('POST', `${UPLOAD}/edits/${id}/bundles`, {
      body: readFileSync(aab), type: 'application/octet-stream', query: { uploadType: 'media' },
    });
    const code = String(bundle.versionCode);
    console.log(`Play took the bundle: version code ${code}.`);
    const used = tracks.find((t) => (t.releases || []).some((r) => (r.versionCodes || []).includes(code)));
    if (used) throw new Error(`Version code ${code} is already on the ${used.track} track. Bump expo.android.versionCode.`);

    const put = (status) => call('PUT', `${API}/edits/${id}/tracks/${track}`, {
      json: { track, releases: [{ name, versionCodes: [code], status, releaseNotes: notes }] },
    });
    try {
      await put('completed');
    } catch (e) {
      // An app Play has not yet reviewed only takes draft releases.
      if (!/draft/i.test(e.apiMessage || '')) throw e;
      console.log('::warning::Play only takes a draft release for this app; it was saved as a draft. Roll it out in Play Console.');
      await put('draft');
    }
    try {
      await call('POST', `${API}/edits/${id}:commit`);
    } catch (e) {
      // With managed publishing on, or when Play asks for it, changes must be sent for review in the Console.
      if (!/changesNotSentForReview/i.test(e.apiMessage || '')) throw e;
      await call('POST', `${API}/edits/${id}:commit`, { query: { changesNotSentForReview: 'true' } });
      console.log('::warning::Play asked for the release to be sent for review by hand: open Play Console, Publishing overview, and send it.');
    }
    committed = true;
    console.log(`Release ${name} (version code ${code}) is on the ${track} track with the notes from ${NOTES_FILE}.`);
  } finally {
    if (!committed) await call('DELETE', `${API}/edits/${id}`).catch(() => {});
  }
}

const [command, ...args] = process.argv.slice(2);
const run = {
  notes: async () => {
    for (const n of parseNotes(readFileSync(NOTES_FILE, 'utf8'))) console.log(`${n.language} (${[...n.text].length}/${NOTES_LIMIT}):\n${n.text}\n`);
  },
  check,
  upload: () => upload(...args),
}[command];

if (run) {
  run().catch((e) => {
    console.error(`::error::${e.message}`);
    process.exit(1);
  });
} else if (command) {
  console.error('Commands: notes, check, upload <aab> <track> <name>');
  process.exit(2);
}
