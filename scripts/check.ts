/**
 * Logic checks that run in plain Node (no device needed):
 *  - every migration applies cleanly and full-text search works
 *  - the auto-linker groups related thoughts and keeps unrelated ones apart
 * Run with: npm run check
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import type { Db } from '../src/db/db';
import { importLegacy, LEGACY_MIGRATIONS } from '../src/db/legacy';
import * as repo from '../src/db/repo';
import { plainDDL } from '../src/db/schema';
import { type OpResult, type Remote, type RemoteRow, syncOnce } from '../src/cloud/sync';
import { groupKeyPoints, keyPoints, splitSentences } from '../src/lib/keypoints.logic';
import { addDismissed, parseDismissed, suggestTags } from '../src/lib/suggest.logic';
import { likelyRepeat, longEnoughToRepeat, olderForRecent, olderRelated, pairKeys } from '../src/lib/resurface.logic';
import { forRequest, mergeResults } from '../src/lib/search.logic';
import { ModelKeeper } from '../src/lib/modelkeeper.logic';
import { barsFor, BARS, MODEL_ID, nearest, pickBar, spread } from '../src/lib/meaning.logic';
import { clampSeek, joinSections, joinWav, nextSpeed } from '../src/lib/voice.logic';
import { dateLabel, dateRange, effectiveSort, hasAnyFilter, isSavedSearch, NO_FILTERS, parseRecent, parseSaved, pushRecent, savedLabel, toggleSaved } from '../src/lib/searchfilters.logic';
import { copySources, duplicateOf, shareFailureReason, sharedFileWord, shareText, sharesFile } from '../src/lib/share.logic';
import { askPrompt, citedNumbers, cleanAnswer, questionTerms } from '../src/lib/ask.logic';
import { applySettings, makeBackup, mediaKey, mediaKeys, mediaName, parseBackup, pickSettings, PORTABLE_SETTINGS, readSettings, restoreBackup } from '../src/lib/backup.logic';
import { restoredMessage, restoreOn, restorePointSummary, shouldRestore, SNAPSHOT_EVERY, snapshotDue } from '../src/lib/restorePoint.logic';
import { splitQuick } from '../src/lib/capture.logic';
import { CAPTURE_DRAFT_KEY, CaptureDraft } from '../src/lib/draft.logic';
import { type Draft, DraftSaver, isEmpty, isPlainLine, isUntouched, noteWords, type NoteWords } from '../src/lib/newnote.logic';
import { questionFor, streak, TEMPLATES, weekOf } from '../src/lib/habits';
import { checkItems, progress, toggleCheck } from '../src/lib/checks';
import { computeGroups } from '../src/lib/groups';
import { fileNames, htmlToMarkdown, markdownToHtml, noteToMarkdown, parseKeep, parseTextFile } from '../src/lib/markdown';
import { dueIn, matchProjects, orphaned } from '../src/lib/projects';
import { DECISION_STEP, decisionRecall, dueRecalls, firstRecall, habitDoneToday, habitStreak, milestone, monthRecap, nextRecall, onThisDay, surprise, toggleHabit } from '../src/lib/recall';
import { joinParagraphs, MAX_TEXT, type OcrLine, paragraphsFromBlocks, paragraphsFromLines } from '../src/lib/ocr.logic';
import { runSummary, translateArgs } from '../src/lib/translate';
import { backupWarning, DAY, hide, parseFailure, parseHidden, weeklyDue } from '../src/lib/backupwarning.logic';
import { headAndLines, howManyFit, MAX_ROWS_EACH, noteLines, parsePicks, prunePicks, rowsFor } from '../src/widgets/notewidget.logic';
import { reportUrl, versionLine } from '../src/lib/feedback.logic';
import { channelFor, checkDue, CHECK_EVERY_MS, compareVersions, newerRelease, parseVersion, plainNotes } from '../src/lib/updates.logic';
import { parseWhen } from '../src/lib/when';
import { eveningNudge, EVENINGS, IDEA_PROMPTS, nextAt, nextEvenings, timeLabel } from '../src/lib/briefs.logic';
import { ACCENT_NAMES, contrast, oklchToHex, paletteFor, parseAppearance, parseNightTheme, resolveTheme, THEMES } from '../src/lib/themes';
import { afterLatest, daySections, inTodayOrder, latestNote, parseTodayOrder, touchedAt } from '../src/lib/today.logic';
import { activeBucket, ageBucket, buildMessage, CAP, daysActiveIn, describe, localDay, notesBucket, plan, rememberDay } from '../src/lib/usage.logic';
import { contextAround, firstPlainMention, linkFirstMention, linksTo, plainMentions } from '../src/lib/backlinks.logic';
import { boldRuns, linkTrigger, newNoteTitle, rankLinks } from '../src/lib/linkpick.logic';
import { matchSlash, menuListHeight, occurrencesBefore, replaceSlashInHtml, slashTrigger, templateBody } from '../src/lib/slash.logic';
import { addColumn, addRow, deleteColumn, deleteRow, extractMarkdownTables, newTable, parseCsv, parseTables, setCell, stringifyTables, tableToMarkdown, tablesToText } from '../src/lib/tables.logic';
import { addDays, CARRIED_HEADING, dailyHeading, dailyHtml, dailyKey, dailyTitle, dayOf, dayStart, htmlText, isDay, unticked } from '../src/lib/daily.logic';
import { changeSummary, MAX_VERSIONS, thinVersions, tokens, versionText, wordDiff } from '../src/lib/history.logic';
import {
  databasePlan,
  databaseState,
  ENCRYPT_TRIES,
  encryptionSummary,
  formatTries,
  KEY_WAIT_LAUNCHES,
  keyNotThereYet,
  mayMakeKey,
  mediaNameOf,
  parseTries,
  plainSizeFromSealed,
  sameCounts,
  sealProgress,
  SQLITE_HEADER,
  tablesToCompare,
  unreadableFolder,
  wrongKey,
} from '../src/lib/crypto.logic';
import { notionId, notionSummary, placePictures, planNotion, resolvePath, titleFromPath } from '../src/lib/notion.logic';
import { queryWords, snippet, whereFound } from '../src/lib/searchwhere.logic';
import { bodyPictureKey, bodyPictures, filesToEncrypt, fitPicture, movePictures, ownPictures, pictureName, showPictures } from '../src/lib/pictures.logic';
import { decodeSafely, isPlainName, safeFileName } from '../src/lib/names.logic';
import { EXIT_LINES, exitLine, savedToday, savedTodayLine } from '../src/lib/exitPrompt.logic';
import { meaningSimilarity, nearMisses, related, relateAll, surfaceTokens, tokenize, whyLinked } from '../src/lib/linker';
import { dayLabel, daysAgo, dueBucket, dueLabel, fileSize, firstUrl, ftsQuery, highlightRuns, hostOf, htmlToText, isFormatted, looksEnglish, nearDuplicate, nextRepeat, nextRepeatUntil, endOfDay, repeatSummary, peopleIn, renameWikiLink, textToHtml, titleOf, wikiLinks } from '../src/lib/text';

// --- database ---
// The same repo code the phone runs, against node:sqlite. On the phone the tables are
// PowerSync views; here they are plain tables with the same columns and no constraints.
function nodeDb(raw = new DatabaseSync(':memory:'), ddl = true): Db {
  if (ddl) raw.exec(plainDDL());
  type P = Parameters<ReturnType<DatabaseSync['prepare']>['run']>;
  const self: Db = {
    run: async (sql, params = []) => {
      raw.prepare(sql).run(...(params as P));
    },
    all: async <T,>(sql: string, params: unknown[] = []) => raw.prepare(sql).all(...(params as P)).map((r) => ({ ...(r as object) })) as T[],
    first: async <T,>(sql: string, params: unknown[] = []) => {
      const r = raw.prepare(sql).get(...(params as P));
      return r ? ({ ...(r as object) } as T) : null;
    },
    tx: async (fn) => {
      raw.exec('BEGIN');
      try {
        const out = await fn(self);
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return self;
}

async function databaseChecks(): Promise<void> {
  const db = nodeDb();
  await repo.prepare(db);
  assert.ok(repo.hasSearchIndex(), 'full-text search is available');
  const count = async (table: string) => (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
  const found = async (q: string) => (await repo.searchThoughts(db, q)).map((t) => t.id);

  await repo.insertThought(db, { id: 'a', kind: 'text', body: 'Sourdough starter needs feeding tonight', created_at: 1 });
  await repo.insertThought(db, { id: 'b', kind: 'text', body: 'Train tickets for the Hampi trip', created_at: 2 });
  await repo.insertThought(db, { id: 'c', kind: 'video', body: '', title: 'holiday.mp4', file_name: 'holiday.mp4', created_at: 3 });
  assert.deepEqual(await found('sourd'), ['a'], 'prefix search finds the thought');
  assert.deepEqual(await found('hampi trip'), ['b']);
  assert.deepEqual(await found('holiday'), ['c'], 'file names are searchable');
  await repo.updateThought(db, 'a', { title: 'Shopping', body: 'Rye flour', body_html: '<html><p><b>Rye</b> flour</p></html>' });
  assert.deepEqual(await found('sourdough'), [], 'the index follows edits');
  assert.deepEqual(await found('rye'), ['a']);
  assert.deepEqual(await found('shopping'), ['a'], 'titles are searched');
  const a = (await repo.getThought(db, 'a'))!;
  assert.equal(a.title, 'Shopping');
  assert.equal(a.todo, 0);
  assert.equal(a.priority, 0);

  // A link is stored once, whichever way round it is given, and a manual link is never downgraded.
  await repo.upsertLink(db, 'b', 'a', 'manual', 1);
  await repo.upsertLink(db, 'a', 'b', 'auto', 0.2);
  assert.deepEqual(await repo.listLinks(db), [{ a_id: 'a', b_id: 'b', kind: 'manual', weight: 1 }]);
  await repo.upsertLink(db, 'a', 'c', 'auto', 0.3);
  await repo.upsertLink(db, 'c', 'a', 'auto', 0.6);
  assert.equal(await count('links'), 2);
  assert.equal((await repo.neighboursOf(db, 'a')).find((n) => n.id === 'c')!.weight, 0.6, 'the weight is updated in place');
  await repo.replaceAutoLinks(db, [{ a: 'b', b: 'c', score: 0.4 }]);
  assert.deepEqual((await repo.listLinks(db)).map((l) => `${l.a_id}${l.b_id}${l.kind}`).sort(), ['abmanual', 'bcauto'], 'rebuilding keeps manual links');

  await repo.addTag(db, 'a', 'Food');
  await repo.addTag(db, 'a', '#food');
  await repo.addTag(db, 'b', 'food');
  assert.equal(await count('tags'), 1, 'a tag exists once whatever its capitals');
  assert.equal(await count('thought_tags'), 2);

  await repo.setMeta(db, 'appearance', 'light');
  await repo.setMeta(db, 'appearance', 'black');
  assert.equal(await count('meta'), 1);
  assert.equal(await repo.getMeta(db, 'appearance'), 'black');

  await repo.setTodo(db, 'a', { remindAt: 5000, notifId: 'n1', repeat: 'weekly' });
  await repo.setTodo(db, 'b', { remindAt: null, notifId: null, repeat: 'daily' });
  await repo.setPriority(db, 'b', true);
  const open = await repo.listOpenTodos(db);
  assert.deepEqual(open.map((t) => t.id), ['a', 'b'], 'timed to-dos come first');
  assert.equal(open[0].repeat, 'weekly');
  assert.equal(open[1].repeat, null, 'a to-do with no time cannot repeat');
  assert.equal(open[1].priority, 1);
  await repo.setDone(db, 'a', true);
  assert.deepEqual((await repo.listOpenTodos(db)).map((t) => t.id), ['b']);
  assert.deepEqual((await repo.listDoneTodos(db)).map((t) => t.id), ['a']);

  const vec = new Float32Array([0.25, -1, 3.5, 1e-7]);
  assert.deepEqual([...repo.hexToVector(repo.vectorToHex(vec))], [...vec], 'a vector survives being stored as text');
  await repo.saveEmbedding(db, 'a', 'm', vec);
  await repo.saveEmbedding(db, 'a', 'm', new Float32Array([1, 2]));
  assert.deepEqual([...(await repo.loadEmbeddings(db, 'm')).get('a')!], [1, 2]);
  assert.deepEqual(await repo.idsWithoutEmbedding(db, 'm'), ['c', 'b']);

  // Deleting a thought removes everything that hung off it. Nothing in the database enforces this; repo.ts does.
  await repo.deleteThought(db, 'a');
  assert.deepEqual((await repo.listLinks(db)).map((l) => l.a_id + l.b_id), ['bc']);
  assert.equal(await count('thought_tags'), 1);
  assert.equal(await count('embeddings'), 0);
  assert.deepEqual(await found('rye'), []);
  // An English version sits beside the original, is searchable, and goes when the note goes.
  await repo.insertThought(db, { id: 'hi', kind: 'text', title: 'आज बाज़ार जाना है', body: '' });
  await repo.saveTranslation(db, 'hi', 'hi', 'Have to go to the market today', null);
  assert.deepEqual(await found('market'), ['hi'], 'the English words find the note');
  assert.equal((await repo.getThought(db, 'hi'))!.en_title, 'Have to go to the market today');
  assert.equal((await repo.listThoughts(db)).find((t) => t.id === 'hi')!.en_lang, 'hi');
  await repo.saveTranslation(db, 'b', 'en', null, null);
  assert.equal((await repo.getThought(db, 'b'))!.en_lang, null, 'a note already in English shows no translation');
  assert.deepEqual(await repo.idsWithoutTranslation(db), ['c']);
  await repo.deleteThought(db, 'hi');
  assert.equal(await count('translations'), 1);

  await repo.deleteThought(db, 'b');
  assert.equal(await count('tags'), 0, 'a tag nobody uses is removed');
  await repo.wipeAll(db);
  assert.equal(await count('thoughts'), 0);
  assert.equal(await repo.getMeta(db, 'appearance'), 'black', 'settings survive deleting everything');

  // --- carrying thoughts over from the old database ---
  for (const upTo of [1, LEGACY_MIGRATIONS.length]) {
    const old = new DatabaseSync(':memory:');
    old.exec('PRAGMA foreign_keys = OFF');
    for (const sql of LEGACY_MIGRATIONS.slice(0, upTo)) old.exec(sql);
    const put = old.prepare(`INSERT INTO thoughts (id, kind, body, title, created_at, updated_at) VALUES (?, 'text', ?, ?, ?, ?)`);
    put.run('x', 'Sourdough starter', null, 10, 11);
    put.run('y', 'Hampi trip', 'Travel', 20, 21);
    old.exec(`INSERT INTO links (a_id, b_id, kind, weight) VALUES ('x', 'y', 'manual', 1)`);
    old.exec(`INSERT INTO tags (id, name) VALUES ('t', 'food'); INSERT INTO thought_tags VALUES ('x', 't')`);
    old.exec(`INSERT INTO meta (key, value) VALUES ('appearance', 'black')`);
    if (upTo > 1) old.exec(`UPDATE thoughts SET todo = 1, remind_at = 99 WHERE id = 'y'`);

    const fresh = nodeDb();
    await repo.prepare(fresh);
    const moved = await importLegacy(fresh, async (sql) => old.prepare(sql).all() as Record<string, unknown>[]);
    assert.equal(moved, 2, `both thoughts come across from a version ${upTo} database`);
    const y = (await repo.getThought(fresh, 'y'))!;
    assert.equal(y.title, 'Travel');
    assert.equal(y.created_at, 20, 'dates are kept');
    assert.equal(y.todo, upTo > 1 ? 1 : 0);
    assert.equal(y.remind_at, upTo > 1 ? 99 : null);
    assert.deepEqual(await repo.listLinks(fresh), [{ a_id: 'x', b_id: 'y', kind: 'manual', weight: 1 }]);
    assert.deepEqual(await repo.tagsOf(fresh, 'x'), [{ id: 't', name: 'food' }]);
    assert.equal(await repo.getMeta(fresh, 'appearance'), 'black');
    assert.deepEqual((await repo.searchThoughts(fresh, 'sourdough')).map((t) => t.id), ['x'], 'search works on what came across');
  }
}

// --- text helpers ---
assert.equal(firstUrl('see https://example.com/a?b=1, later'), 'https://example.com/a?b=1');
assert.equal(hostOf('https://www.Example.com/x'), 'example.com');
assert.equal(titleOf({ title: null, body: '', kind: 'voice', url: null }), 'Voice note');
assert.equal(ftsQuery('  "; DROP -- '), '"drop"*');
assert.equal(ftsQuery('!!!'), null);

// --- linker ---
assert.deepEqual(tokenize('The running shoes'), ['runn', 'shoe']);
const docs = [
  { id: '1', text: 'Sourdough: feed the starter at night, bake in the morning' },
  { id: '2', text: 'Sourdough crumb was too dense, try a longer proof' },
  { id: '3', text: 'Trip to Hampi in January, check the train' },
  { id: '4', text: 'Hampi: rent a scooter, sunrise at Matanga hill' },
  { id: '5', text: 'Quarterly tax filing is due', url: 'https://tax.example/file' },
  { id: '6', text: 'Read later', url: 'https://tax.example/guide' },
];
const hits = related(docs[0], docs).map((h) => h.id);
assert.deepEqual(hits, ['2'], `sourdough links to sourdough only, got ${hits}`);
assert.deepEqual(related(docs[2], docs).map((h) => h.id), ['4']);
assert.ok(related(docs[5], docs).some((h) => h.id === '5'), 'same website links two thoughts');
const all = relateAll(docs);
assert.ok(all.every((l) => l.a < l.b), 'pairs are ordered');
assert.equal(new Set(all.map((l) => `${l.a}-${l.b}`)).size, all.length, 'no duplicate pairs');
assert.ok(!all.some((l) => l.a === '1' && l.b === '3'), 'unrelated thoughts stay apart');

assert.deepEqual(surfaceTokens('Feeding starters')[1], { stem: 'starter', surface: 'starters' });
assert.equal(whyLinked(docs[0], docs[1]), 'Both mention sourdough');
assert.equal(whyLinked(docs[4], docs[5]), 'Both from tax.example');

// --- groups ---
const grouped = computeGroups(
  docs.map((d, i) => ({ id: d.id, text: d.text, created_at: i })),
  all.map((l) => ({ a: l.a, b: l.b, weight: l.score })),
);
const named = new Map(grouped.groups.map((g) => [g.name, g.members.slice().sort()]));
assert.deepEqual(named.get('Sourdough'), ['1', '2'], `groups: ${[...named.keys()]}`);
assert.deepEqual(named.get('Hampi'), ['3', '4']);
assert.equal(grouped.groupOf.get('1'), grouped.groupOf.get('2'));
assert.notEqual(grouped.groupOf.get('1'), grouped.groupOf.get('3'));
assert.equal(new Set(grouped.groups.map((g) => g.id)).size, grouped.groups.length, 'group ids are unique');
const again = computeGroups(
  docs.map((d, i) => ({ id: d.id, text: d.text, created_at: i })).reverse(),
  all.map((l) => ({ a: l.a, b: l.b, weight: l.score })).reverse(),
);
assert.deepEqual(again.groups.map((g) => g.id), grouped.groups.map((g) => g.id), 'grouping does not depend on input order');
assert.deepEqual(computeGroups([{ id: 'x', text: 'alone', created_at: 1 }], []).loose, ['x']);

// A group named by a phrase: "Car service", not "Car" or "Service" alone; and a stable name.
const carNotes = [
  { id: 'c1', text: 'Car service due in March', created_at: 1 },
  { id: 'c2', text: 'Booked the car service for Friday', created_at: 2 },
  { id: 'c3', text: 'Car service invoice paid', created_at: 3 },
  { id: 'c4', text: 'Wash the car on Sunday', created_at: 4 },
  { id: 'c5', text: 'Service the bike chain', created_at: 5 },
  { id: 'g1', text: 'Tomatoes need staking in June', created_at: 6 },
  { id: 'g2', text: 'Basil and tomatoes by the window', created_at: 7 },
];
const carLinks = [['c1', 'c2'], ['c2', 'c3'], ['c1', 'c3'], ['g1', 'g2']].map(([a, b]) => ({ a, b, weight: 1 }));
const carGroups = computeGroups(carNotes, carLinks);
assert.equal(carGroups.groups.find((g) => g.members.includes('c1'))!.name, 'Car service', 'a phrase beats a word that appears in other notes');
assert.equal(carGroups.groups.find((g) => g.members.includes('g1'))!.name, 'Tomatoes', 'a single word stays when it is the better name');
assert.deepEqual(computeGroups([...carNotes].reverse(), [...carLinks].reverse()).groups.map((g) => g.name), carGroups.groups.map((g) => g.name), 'names do not depend on input order');
// Nothing shared: the note nearest the middle names the group, only when vectors are at hand.
const loneNotes = [{ id: 'p', text: 'alpha one', created_at: 1 }, { id: 'q', text: 'Beta thought here\nsecond line', created_at: 2 }, { id: 'r', text: 'gamma end', created_at: 3 }];
const loneLinks = [['p', 'q'], ['q', 'r']].map(([a, b]) => ({ a, b, weight: 1 }));
const lv = new Map([['p', Float32Array.from([1, 0])], ['q', Float32Array.from([0.7071, 0.7071])], ['r', Float32Array.from([0, 1])]]);
assert.equal(computeGroups(loneNotes, loneLinks).groups[0].name, '3 linked thoughts', 'without vectors, as before');
assert.equal(computeGroups(loneNotes, loneLinks, lv).groups[0].name, 'Beta thought here', 'with vectors, the middle note\'s first line');

// --- dates and highlights ---
const noon = new Date(2026, 10, 16, 12).getTime();
assert.equal(dayLabel(noon - 3_600_000, noon), 'Today');
assert.equal(dayLabel(noon - 20 * 3_600_000, noon), 'Yesterday');
assert.equal(daysAgo(noon - 13 * 3_600_000, noon), 1, 'late last night counts as yesterday');
assert.deepEqual(highlightRuns('Sourdough crumb', 'sour'), [{ text: 'Sour', hit: true }, { text: 'dough crumb', hit: false }]);
assert.deepEqual(highlightRuns('a (b', '('), [{ text: 'a (b', hit: false }]);

// --- linking by meaning ---
{
  const unit = (v: number[]) => {
    const norm = Math.hypot(...v);
    return new Float32Array(v.map((x) => x / norm));
  };
  const car = { id: 'car', text: 'The car is due for an oil change', vec: unit([1, 0.1, 0]) };
  const garage = { id: 'garage', text: 'Book the vehicle in for maintenance', vec: unit([0.9, 0.3, 0]) };
  const bread = { id: 'bread', text: 'Feed the sourdough starter', vec: unit([0, 0.1, 1]) };
  assert.deepEqual(related({ ...car, vec: undefined }, [{ ...garage, vec: undefined }, bread]), [], 'no shared words, no link');
  assert.deepEqual(related(car, [garage, bread]).map((h) => h.id), ['garage'], 'close meaning links them');
  assert.ok(meaningSimilarity(car.vec, bread.vec) < 0.2);
  assert.equal(meaningSimilarity(car.vec, new Float32Array(2)), 0, 'vectors of different sizes never match');
  assert.equal(whyLinked(car, garage), 'Similar meaning');

  // Real sentence vectors are all somewhat alike. Thirty thoughts in three topics, where even
  // unrelated ones score about 0.4, must still come out as three groups and not one.
  const topics = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const crowd = Array.from({ length: 30 }, (_, i) => {
    const t = topics[i % 3];
    const wobble = [Math.sin(i * 1.7) * 0.25, Math.cos(i * 2.3) * 0.25, Math.sin(i * 0.9) * 0.25];
    // A large shared component makes every pair similar, as the model does.
    return { id: `c${String(i).padStart(2, '0')}`, text: `note number ${i} zq${i}`, vec: unit([t[0] + wobble[0] + 0.9, t[1] + wobble[1] + 0.9, t[2] + wobble[2] + 0.9]) };
  });
  assert.ok(meaningSimilarity(crowd[0].vec, crowd[1].vec) > 0.5, 'the fixture really is crowded');
  const crowdLinks = relateAll(crowd);
  const topicOf = (id: string) => Number(id.slice(1)) % 3;
  const wrong = crowdLinks.filter((l) => topicOf(l.a) !== topicOf(l.b)).length;
  assert.ok(crowdLinks.length >= 20, `expected a connected crowd, got ${crowdLinks.length} links`);
  assert.ok(wrong <= crowdLinks.length * 0.1, `${wrong} of ${crowdLinks.length} links cross topics`);
  const crowdGroups = computeGroups(
    crowd.map((d, i) => ({ id: d.id, text: d.text, created_at: i })),
    crowdLinks.map((l) => ({ a: l.a, b: l.b, weight: l.score })),
  );
  assert.ok(crowdGroups.groups.length >= 3, `one blob would be wrong; got ${crowdGroups.groups.length} groups`);
  assert.ok(Math.max(...crowdGroups.groups.map((x) => x.members.length)) <= 14, 'no group swallows the rest');
  const one = related(crowd[0], crowd).map((h) => h.id);
  assert.ok(one.length > 0 && one.every((id) => topicOf(id) === 0), `a single thought links within its topic: ${one}`);
  const g = computeGroups(
    [car, garage, bread].map((d, i) => ({ id: d.id, text: d.text, created_at: i })),
    relateAll([car, garage, bread]).map((l) => ({ a: l.a, b: l.b, weight: l.score })),
  );
  assert.equal(g.groupOf.get('car'), g.groupOf.get('garage'), 'and they share a group');
  assert.deepEqual(g.loose, ['bread']);
}

// --- due times and sizes ---
assert.equal(dueLabel(noon + 30 * 60_000, noon), 'In 30 min');
assert.equal(dueLabel(noon + 5 * 3_600_000, noon), 'Today, 5:00 pm');
assert.equal(dueLabel(noon + 21 * 3_600_000, noon), 'Tomorrow, 9:00 am');
assert.equal(dueLabel(noon - 3_600_000, noon), 'Overdue since 11:00 am');
assert.equal(dueLabel(noon - 30 * 3_600_000, noon), 'Overdue since yesterday');
assert.equal(fileSize(1536), '2 KB');
assert.equal(fileSize(5 * 1024 * 1024), '5.0 MB');

// --- Engram Cloud: two phones and a stand-in server ---
// The stand-in follows the same rules as supabase/migrations/0001 (which is checked
// separately against the real database): revisions, conflicts, tombstones, receipts.
function fakeCloud() {
  let seq = 0;
  const rows = new Map<string, RemoteRow & { revision?: number }>();
  const receipts = new Map<string, { results: OpResult[] }>();
  let dropNextReply = false;
  const remote: Remote = {
    apply: async (batchId, ops) => {
      let answer = receipts.get(batchId);
      if (!answer) {
        const results: OpResult[] = [];
        for (const op of ops) {
          const key = `${op.t}/${op.id}`;
          const had = rows.get(key);
          if (op.t !== 'thoughts') {
            if (op.del) {
              if (had && !had.deleted) rows.set(key, { ...had, deleted: true, seq: ++seq });
            } else rows.set(key, { ...(op.row ?? {}), t: op.t, id: op.id, deleted: false, seq: ++seq });
            results.push({ t: op.t, id: op.id, s: 'ok' });
          } else if (op.del) {
            if (had && !had.deleted) rows.set(key, { t: 'thoughts', id: op.id, deleted: true, body: '', title: null, seq: ++seq, revision: (had.revision ?? 0) + 1 });
            results.push({ t: op.t, id: op.id, s: 'ok' });
          } else if (!had) {
            rows.set(key, { ...(op.row ?? {}), t: 'thoughts', id: op.id, deleted: false, seq: ++seq, revision: 1 });
            results.push({ t: op.t, id: op.id, s: 'ok', rev: 1 });
          } else if (had.deleted) {
            results.push({ t: op.t, id: op.id, s: 'gone' });
          } else if ((op.base ?? null) !== had.revision && [had.title ?? '', had.body ?? '', had.body_html ?? ''].join('\u0000') !== [op.row?.title ?? '', op.row?.body ?? '', op.row?.body_html ?? ''].join('\u0000')) {
            results.push({ t: op.t, id: op.id, s: 'conflict', rev: had.revision });
          } else {
            const revision = (had.revision ?? 0) + 1;
            rows.set(key, { ...(op.row ?? {}), t: 'thoughts', id: op.id, deleted: false, seq: ++seq, revision });
            results.push({ t: op.t, id: op.id, s: 'ok', rev: revision });
          }
        }
        answer = { results };
        receipts.set(batchId, answer);
      }
      if (dropNextReply) {
        dropNextReply = false;
        throw new Error('the reply was lost');
      }
      return answer;
    },
    pull: async (after) => {
      const page = [...rows.values()].filter((r) => r.seq > after).sort((x, y) => x.seq - y.seq).slice(0, 3);
      return { rows: page, cursor: page.length ? page[page.length - 1].seq : after, more: page.length >= 3 };
    },
    thought: async (id) => rows.get(`thoughts/${id}`) ?? null,
  };
  return { remote, rows, loseNextReply: () => (dropNextReply = true) };
}

async function cloudChecks(): Promise<void> {
  const cloud = fakeCloud();
  let n = 0;
  const id = () => `batch-${++n}`;
  // Each "phone" is its own database. repo's tracking switch is shared, as there is one phone per process in real life.
  const a = nodeDb();
  const b = nodeDb();
  await repo.prepare(a);
  await repo.prepare(b);
  const titles = async (db: Db) => (await repo.listThoughts(db)).map((t) => t.title ?? t.body).sort();

  // Before sync is on, nothing is recorded for sending.
  repo.setTracking(false);
  await repo.insertThought(a, { id: 'old', kind: 'text', title: 'Written before signing in', body: '' });
  assert.equal(await repo.outboxCount(a), 0, 'nothing is queued while signed out');

  // Signing in queues what is already on the phone.
  repo.setTracking(true);
  await repo.markEverything(a);
  await repo.insertThought(a, { id: 'n1', kind: 'text', title: 'Sourdough', body: 'feed the starter' });
  await repo.addTag(a, 'n1', 'food');
  await repo.upsertLink(a, 'n1', 'old', 'manual', 1);
  await repo.upsertLink(a, 'n1', 'old2', 'auto', 0.4);
  let done = await syncOnce(a, cloud.remote, id);
  assert.equal(done.sent, 5, 'two thoughts, a tag, its assignment and the hand-made link are sent; the automatic link is not');
  assert.equal(await repo.outboxCount(a), 0);
  assert.equal(await repo.getRev(a, 'n1'), 1);

  // The second phone receives them, across several pages.
  done = await syncOnce(b, cloud.remote, id);
  assert.deepEqual(await titles(b), ['Sourdough', 'Written before signing in']);
  assert.deepEqual((await repo.tagsOf(b, 'n1')).map((t) => t.name), ['food']);
  assert.deepEqual((await repo.listLinks(b)).map((l) => l.kind), ['manual']);
  assert.deepEqual((await repo.searchThoughts(b, 'starter')).map((t) => t.id), ['n1'], 'what arrives is searchable');
  assert.equal(await repo.outboxCount(b), 0, 'receiving queues nothing to send back');
  assert.ok(done.touched.includes('n1'));

  // A to-do set on one phone reaches the other. Alarm ids and file paths never leave.
  await repo.setTodo(b, 'n1', { remindAt: 5000, notifId: 'alarm-on-b', repeat: 'weekly' });
  await syncOnce(b, cloud.remote, id);
  assert.equal(cloud.rows.get('thoughts/n1')!.notif_id, undefined, 'the alarm id is not sent');
  assert.equal('media_path' in cloud.rows.get('thoughts/n1')!, false, 'the file path is not sent');
  await syncOnce(a, cloud.remote, id);
  const onA = (await repo.getThought(a, 'n1'))!;
  assert.equal(onA.todo, 1);
  assert.equal(onA.remind_at, 5000);
  assert.equal(onA.repeat, 'weekly');

  // A lost reply: the same batch goes again and is applied once.
  await repo.updateThought(a, 'old', { title: 'Renamed', body: '', body_html: null });
  cloud.loseNextReply();
  await assert.rejects(syncOnce(a, cloud.remote, id));
  assert.equal(await repo.outboxCount(a), 1, 'a change stays queued until the server has answered');
  await syncOnce(a, cloud.remote, id);
  assert.equal(cloud.rows.get('thoughts/old')!.revision, 2, 'applied once, not twice');
  assert.equal(await repo.outboxCount(a), 0);

  // The same note edited on both phones: neither set of words is lost.
  await syncOnce(b, cloud.remote, id);
  await repo.updateThought(a, 'n1', { title: 'Sourdough', body: 'A says: feed it at night', body_html: null });
  await repo.updateThought(b, 'n1', { title: 'Sourdough', body: 'B says: feed it in the morning', body_html: null });
  await syncOnce(a, cloud.remote, id);
  done = await syncOnce(b, cloud.remote, id);
  assert.equal(done.copies, 1, 'the second phone is told its words were kept as a copy');
  assert.equal((await repo.getThought(b, 'n1'))!.body, 'A says: feed it at night', 'the original takes the first words to arrive');
  const kept = (await repo.listThoughts(b)).find((t) => t.body === 'B says: feed it in the morning' && /from this phone/.test(t.title ?? ''));
  assert.ok(kept);
  assert.equal(kept.todo, 1, 'the copy keeps its to-do');
  assert.equal(kept.repeat, 'weekly', 'and its repeat');
  assert.ok(done.touched.includes(kept.id), 'the copy is handed to the alarms');
  await syncOnce(a, cloud.remote, id);
  assert.ok((await repo.listThoughts(a)).some((t) => t.body === 'B says: feed it in the morning'), 'the copy reaches the first phone too');
  assert.deepEqual(await titles(a), await titles(b), 'both phones end up the same');

  // Deleted on one phone, edited on the other: the deletion stands and the edit survives as a new note.
  await repo.deleteThought(a, 'old');
  await repo.updateThought(b, 'old', { title: 'Renamed', body: 'a late thought', body_html: null });
  await syncOnce(a, cloud.remote, id);
  done = await syncOnce(b, cloud.remote, id);
  assert.equal(await repo.getThought(b, 'old'), null);
  assert.ok((await repo.listThoughts(b)).some((t) => t.body === 'a late thought' && /deleted on another device/.test(t.title ?? '')));
  await syncOnce(a, cloud.remote, id);
  assert.deepEqual(await titles(a), await titles(b));
  assert.equal(cloud.rows.get('thoughts/old')!.body, '', 'the cloud keeps no words of a deleted note');

  // Removing a tag and a hand-made link travels too.
  const tag = (await repo.tagsOf(a, 'n1'))[0];
  await repo.removeTag(a, 'n1', tag.id);
  await syncOnce(a, cloud.remote, id);
  await syncOnce(b, cloud.remote, id);
  assert.deepEqual(await repo.tagsOf(b, 'n1'), []);
  repo.setTracking(false);
}

// --- streaks, the week, and the daily question ---
{
  const at = (daysBack: number, hour = 12) => new Date(2026, 10, 16 - daysBack, hour).getTime();
  const nowH = at(0, 18);
  assert.equal(streak([], nowH), 0);
  assert.equal(streak([{ created_at: at(0) }, { created_at: at(1) }, { created_at: at(2) }, { created_at: at(4) }], nowH), 3);
  assert.equal(streak([{ created_at: at(1) }, { created_at: at(2) }], nowH), 2, 'not having written yet today keeps yesterday\'s streak');
  assert.equal(streak([{ created_at: at(2) }], nowH), 0, 'a missed day ends it');
  const w = weekOf(
    [
      { created_at: at(0) },
      { created_at: at(0) },
      { created_at: at(6) },
      { created_at: at(9), todo: 1, done_at: at(1) },
      { created_at: at(9), todo: 1, done_at: null, remind_at: at(2) },
      { created_at: at(30), todo: 1, done_at: null, remind_at: null },
    ],
    nowH,
  );
  assert.deepEqual([w.captured, w.done, w.open, w.overdue], [3, 1, 2, 1]);
  assert.deepEqual(w.perDay, [1, 0, 0, 0, 0, 0, 2]);
  assert.equal(questionFor(nowH), questionFor(at(0, 1)), 'one question for the whole day');
  assert.notEqual(questionFor(nowH), questionFor(at(1)));
}

// --- a quick line is a title ---
assert.deepEqual(splitQuick('  Call the bank  '), { title: 'Call the bank', body: '' });
assert.deepEqual(splitQuick('Trip ideas\n\nHampi in January\nBook the train'), { title: 'Trip ideas', body: 'Hampi in January\nBook the train' });
assert.deepEqual(splitQuick('x'.repeat(200)), { title: null, body: 'x'.repeat(200) }, 'a very long line is body text, not a title');

// --- formatted notes ---
assert.equal(htmlToText('<html><h2>Plan</h2><ul><li>Buy <b>rye</b> &amp; salt</li><li>Bake</li></ul><p>Done</p></html>'), 'Plan\nBuy rye & salt\nBake\nDone');
assert.equal(isFormatted('<html><p>plain words</p><br></html>'), false, 'paragraphs alone are not formatting');
assert.equal(isFormatted('<html><p>some <b>bold</b></p></html>'), true);
assert.equal(isFormatted('<html><p>plain words</p><img src="file:///data/media/a.jpg" width="10" height="10"/></html>'), true, 'a picture is kept, also when the words around it are plain');
assert.equal(htmlToText(textToHtml('one <two>\n\nthree & four')), 'one <two>\n\nthree & four', 'plain words survive a round trip');

// --- repeating reminders and the parts of the to-do list ---
const nineAm = new Date(2026, 0, 31, 9, 0).getTime();
assert.equal(nextRepeat(nineAm, 'daily', nineAm + 1), new Date(2026, 1, 1, 9, 0).getTime());
assert.equal(nextRepeat(nineAm, 'weekly', nineAm + 15 * 86_400_000), new Date(2026, 1, 21, 9, 0).getTime(), 'skips occurrences already missed');
assert.equal(nextRepeat(nineAm, 'monthly', nineAm + 1), new Date(2026, 1, 28, 9, 0).getTime(), 'the 31st falls back to a short month\'s last day');
// An end date: the occurrence on that very day still comes, the one after it does not.
const endsFeb7 = endOfDay(new Date(2026, 1, 7, 9, 0).getTime());
assert.equal(nextRepeatUntil(nineAm, 'weekly', null, nineAm + 1), new Date(2026, 1, 7, 9, 0).getTime(), 'no end date behaves as before');
assert.equal(nextRepeatUntil(nineAm, 'weekly', endsFeb7, nineAm + 1), new Date(2026, 1, 7, 9, 0).getTime(), 'an occurrence exactly on the end date counts');
assert.equal(nextRepeatUntil(new Date(2026, 1, 7, 9, 0).getTime(), 'weekly', endsFeb7, new Date(2026, 1, 7, 9, 0).getTime() + 1), null, 'the next one would pass it');
assert.equal(nextRepeatUntil(nineAm, 'daily', endsFeb7, nineAm + 1), new Date(2026, 1, 1, 9, 0).getTime());
assert.equal(repeatSummary('weekly', endsFeb7), 'Repeats weekly until 7 Feb');
assert.equal(repeatSummary('daily', null), 'Repeats daily');
assert.equal(dueBucket(null, noon), 'No date');
assert.equal(dueBucket(noon - 1, noon), 'Overdue');
assert.equal(dueBucket(noon + 3_600_000, noon), 'Today');
assert.equal(dueBucket(noon + 24 * 3_600_000, noon), 'Tomorrow');
assert.equal(dueBucket(noon + 3 * 86_400_000, noon), 'This week');
assert.equal(dueBucket(noon + 30 * 86_400_000, noon), 'Later');


// --- reminders in plain words ---
// `noon` is Monday 16 November 2026, 12:00.
const at = (y: number, mo: number, d: number, h = 9, mi = 0) => new Date(y, mo, d, h, mi).getTime();
const whenIs = (text: string) => parseWhen(text, noon)?.at ?? null;
assert.equal(whenIs('Call the bank Friday 10am'), at(2026, 10, 20, 10));
assert.equal(whenIs('renew passport in 2 weeks'), at(2026, 10, 30));
assert.equal(whenIs('Dentist tomorrow'), at(2026, 10, 17));
assert.equal(whenIs('dinner with Meera tonight'), at(2026, 10, 16, 20));
assert.equal(whenIs('dinner tonight at 8'), at(2026, 10, 16, 20));
assert.equal(whenIs('stand-up today 5pm'), at(2026, 10, 16, 17));
assert.equal(whenIs('stand-up today 9am'), null, 'a time already gone today sets nothing');
assert.equal(whenIs('today was a good day'), null, '"today" alone says nothing about when');
assert.equal(whenIs('take the bread out in 20 minutes'), noon + 20 * 60_000);
assert.equal(whenIs('check the oven in an hour'), noon + 3_600_000);
assert.equal(whenIs('plan the trip next week'), at(2026, 10, 23));
assert.equal(whenIs('review budget next Friday'), at(2026, 10, 27), '"next Friday" is the one in the week after this');
assert.equal(whenIs('gym on Monday 6:30 pm'), at(2026, 10, 16, 18, 30), 'today, when the day named is today and the time is still ahead');
assert.equal(whenIs('gym on Monday'), at(2026, 10, 23), 'with no time, a weekday named on that weekday means the next one');
assert.equal(whenIs('market on Sat'), at(2026, 10, 21));
assert.equal(whenIs('pay rent 3 Dec'), at(2026, 11, 3));
assert.equal(whenIs('birthday Dec 3 at 18:30'), at(2026, 11, 3, 18, 30));
assert.equal(whenIs('file taxes 3 Jan'), at(2027, 0, 3), 'a date already past this year means next year');
assert.equal(whenIs('report due on the 20th'), at(2026, 10, 20));
assert.equal(whenIs('call mum at 6'), at(2026, 10, 16, 18), '"at 6" with no am or pm is the next six on the clock in waking hours');
assert.equal(whenIs('take pill 7am'), at(2026, 10, 17, 7), 'a clock time already past is tomorrow');
assert.equal(whenIs('Sourdough crumb was too dense'), null);
assert.equal(whenIs('The 3 body problem'), null);
assert.equal(whenIs('I may go for a run'), null, 'the word may is not the month');
assert.equal(whenIs('Sat on the bench and thought, the sun was out'), null, '"Sat" and "sun" are words, not days, unless they follow on, next or this');
assert.equal(whenIs('https://example.com/friday-10am'), null, 'web addresses are never read for dates');
assert.equal(parseWhen('Call the bank Friday 10am', noon)?.phrase, 'Friday 10am');

// Hindi and Hinglish, in Latin letters and Devanagari.
assert.equal(whenIs('kal subah 9 baje bank jaana hai'), at(2026, 10, 17, 9));
assert.equal(parseWhen('kal subah 9 baje bank jaana hai', noon)?.phrase, 'kal subah 9 baje');
assert.equal(whenIs('कल शाम 6 बजे मीटिंग'), at(2026, 10, 17, 18));
assert.equal(parseWhen('कल शाम 6 बजे मीटिंग', noon)?.phrase, 'कल शाम 6 बजे');
assert.equal(whenIs('कल सुबह ९ बजे दफ्तर जाना है'), at(2026, 10, 17, 9), 'Devanagari digits');
assert.equal(whenIs('kal shaam ko 6 baje'), at(2026, 10, 17, 18));
assert.equal(whenIs('kal raat 9 baje dawai leni hai'), at(2026, 10, 17, 21));
assert.equal(whenIs('kal dopahar 1 baje lunch'), at(2026, 10, 17, 13));
assert.equal(whenIs('kal subah bank jaana hai'), at(2026, 10, 17, 8), 'a part of the day alone has its usual hour');
assert.equal(whenIs('kal doodh lena hai'), at(2026, 10, 17, 9), 'a future verb makes kal tomorrow');
assert.equal(whenIs('parso 5 baje doctor'), at(2026, 10, 18, 17));
assert.equal(whenIs('aaj shaam 6 baje gym'), at(2026, 10, 16, 18));
assert.equal(whenIs('आज रात 9 बजे'), at(2026, 10, 16, 21));
assert.equal(whenIs('aaj subah 9 baje gym'), null, 'a time already gone today sets nothing');
assert.equal(whenIs('ravivar subah 10 baje puja'), at(2026, 10, 22, 10));
assert.equal(whenIs('शुक्रवार को बैंक जाना है'), at(2026, 10, 20, 9));
assert.equal(whenIs('somvar 6 baje meeting'), at(2026, 10, 16, 18), 'today when the named weekday is today and the time is ahead');
assert.equal(whenIs('agle hafte report bhejna hai'), at(2026, 10, 23));
assert.equal(whenIs('अगले हफ्ते छुट्टी'), at(2026, 10, 23));
assert.equal(whenIs('2 din mein form bharna hai'), at(2026, 10, 18));
assert.equal(whenIs('do din mein form bharna hai'), at(2026, 10, 18));
assert.equal(whenIs('3 ghante mein call karna'), noon + 3 * 3_600_000);
assert.equal(whenIs('30 minute mein chai'), noon + 30 * 60_000);
assert.equal(whenIs('५ मिनट में खाना'), noon + 5 * 60_000);
assert.equal(whenIs('2 दिन में'), at(2026, 10, 18));
assert.equal(whenIs('kal ka din accha tha'), null, 'kal with no cue of the future is yesterday or nothing');
assert.equal(whenIs('kal gaya tha bank'), null);
assert.equal(whenIs('kal 9 baje gaya tha'), null, 'a past cue beats a clock time');
assert.equal(whenIs('कल बहुत बारिश हुई'), null);
assert.equal(whenIs('aaj'), null);
assert.equal(whenIs('aaj ka din'), null);
assert.equal(whenIs('subah uthna'), null);
assert.equal(whenIs('kal'), null);

// --- sharing and duplicating a note ---
const sample: Thought = { id: 'n1', kind: 'image', title: 'Receipt', body: 'milk and eggs', body_html: '<html><p>milk</p></html>', url: null, source: 'share', media_path: 'file:///m/a.png', duration_ms: null, file_name: 'a.png', mime_type: 'image/png', file_size: 10, todo: 1, remind_at: 5, repeat: 'daily', priority: 1, done_at: null, notif_id: 'x', event_id: null, event_title: null, event_at: null, created_at: 1, updated_at: 2, pinned: 9, trashed_at: null, recall_step: 1, recall_at: 3, list: 'someday', focus_min: 5, repeat_until: 7 };
assert.equal(shareText(sample), 'Receipt\n\nmilk and eggs');
assert.equal(shareText({ title: 'Read', body: '', url: 'https://example.com/a', file_name: null }), 'Read\n\nhttps://example.com/a', 'a link note shares its address');
assert.equal(shareText({ title: null, body: '', url: null, file_name: 'plan.pdf' }), 'plan.pdf');
assert.equal(sharesFile(sample), true, 'a picture shares its file');
assert.equal(sharesFile({ kind: 'voice', media_path: 'file:///v.m4a', body: 'transcript' }), false, 'a voice note with words shares the words');
assert.equal(sharesFile({ kind: 'voice', media_path: 'file:///v.m4a', body: '' }), true);
assert.equal(sharesFile({ kind: 'text', media_path: null, body: 'x' }), false);
const copy = duplicateOf(sample, 'file:///m/b.png');
assert.equal(copy.title, 'Receipt copy');
assert.equal(copy.media_path, 'file:///m/b.png', 'a copy gets its own file path');
for (const k of ['todo', 'remind_at', 'repeat', 'repeat_until', 'priority', 'done_at', 'pinned', 'trashed_at', 'recall_step', 'recall_at', 'list', 'focus_min', 'id'] as const) {
  assert.equal((copy as Record<string, unknown>)[k], undefined, `a copy does not carry ${k}`);
}
assert.deepEqual([copy.body, copy.body_html, copy.kind, copy.mime_type, copy.file_name], [sample.body, sample.body_html, 'image', 'image/png', 'a.png']);

// --- what a search remembers ---
const sNow = new Date(2026, 10, 16, 12, 0).getTime(); // Monday 16 November 2026
assert.deepEqual(dateRange('today', sNow), { from: new Date(2026, 10, 16).getTime(), to: new Date(2026, 10, 17).getTime() });
assert.deepEqual(dateRange('week', sNow), { from: new Date(2026, 10, 10).getTime(), to: null });
assert.deepEqual(dateRange('old', sNow), { from: null, to: new Date(2026, 4, 16).getTime() });
assert.equal(dateLabel(null, null, sNow), null);
assert.equal(dateLabel(dateRange('month', sNow).from, null, sNow), 'This month');
assert.equal(dateLabel(new Date(2026, 2, 3).getTime(), new Date(2026, 2, 10).getTime(), sNow), '3 Mar to 9 Mar');
assert.equal(effectiveSort(null, true), 'match');
assert.equal(effectiveSort(null, false), 'newest');
assert.equal(effectiveSort('oldest', true), 'oldest');
assert.equal(hasAnyFilter(NO_FILTERS), false);
assert.equal(hasAnyFilter({ ...NO_FILTERS, tag: 'x' }), true);
// Old saved searches were plain strings and must still load.
assert.deepEqual(parseSaved('["sourdough"," ","trip"]'), [{ q: 'sourdough' }, { q: 'trip' }]);
const withFilters = { q: 'garden', kind: null, tag: 'work', from: 5, to: null, todo: 'open' as const, sort: 'newest' as const };
assert.deepEqual(parseSaved(JSON.stringify([withFilters, 'old'])), [withFilters, { q: 'old' }], 'a saved search restores its filters');
assert.deepEqual(parseSaved('not json'), []);
assert.deepEqual(parseSaved('{"q":1}'), []);
let savedList = toggleSaved([], withFilters);
assert.equal(isSavedSearch(savedList, { ...withFilters, q: 'GARDEN', tag: 'Work' }), true, 'the same search whatever its capitals');
assert.equal(isSavedSearch(savedList, { ...withFilters, todo: 'done' }), false, 'a different filter is a different search');
assert.deepEqual(toggleSaved(savedList, withFilters), [], 'saving again removes it');
for (let i = 0; i < 20; i++) savedList = toggleSaved(savedList, { q: `q${i}` });
assert.equal(savedList.length, 12);
assert.equal(savedLabel({ q: 'garden', tag: 'work', todo: 'open' }, sNow), 'garden · #work · Open to-dos');
assert.deepEqual(pushRecent(['b', 'a'], ' A '), ['A', 'b']);
assert.equal(pushRecent(Array.from({ length: 8 }, (_, i) => `q${i}`), 'new').length, 8);
assert.deepEqual(pushRecent(['a'], '  '), ['a']);
assert.deepEqual(parseRecent('["x",3,"y"]'), ['x', 'y']);

// --- similarity bars ---
for (const [model, b] of Object.entries(BARS)) {
  for (const [k, v] of Object.entries(b)) assert.ok(typeof v === 'number' && Number.isFinite(v) && v > 0, `bar ${k} for ${model} is a number`);
  assert.ok(b.SEARCH_BAR < b.DUPLICATE_BAR, 'a duplicate needs to be closer than a search match');
}
assert.doesNotThrow(() => barsFor(MODEL_ID), 'the current model has bars');
assert.throws(() => barsFor('some-new-model'), /No similarity bars/, 'a new model cannot inherit the old numbers');
assert.deepEqual(spread([0.5, 0.1, 0.3, 0.9, 0.7]), { n: 5, min: 0.1, p10: 0.1, p50: 0.5, p90: 0.9, max: 0.9 });
assert.equal(pickBar([0.5, 0.6, 0.7], [0.1, 0.2, 0.3]), 0.5, 'a clean split picks the lowest bar that keeps all matches... ');
assert.equal(pickBar([0.3, 0.6, 0.7], [0.1, 0.35, 0.4], 0.5), 0.6, 'preferring misses lifts the bar');
assert.equal(pickBar([0.3, 0.6, 0.7], [0.1, 0.35, 0.4], 3), 0.3, 'preferring catches lowers it');
const unitV = (...x: number[]) => Float32Array.from(x.map((v) => v / Math.hypot(...x)));
const vs = new Map([['a', unitV(1, 0)], ['b', unitV(1, 1)], ['c', unitV(0, 1)]]);
assert.deepEqual(nearest(unitV(1, 0), vs, 0.5).map((n) => n.id), ['a', 'b'], 'closest first, below the bar left out');
assert.deepEqual(nearest(unitV(1, 0), vs, 0.5, 50, new Set(['a'])).map((n) => n.id), ['b'], 'skipped ids are left out');

// --- search by meaning: merging the two lists ---
const nt = (id: string) => ({ id });
const merged = mergeResults([nt('k1'), nt('k2'), nt('k3')], [{ item: nt('m1'), cos: 0.9 }, { item: nt('k3'), cos: 0.8 }, { item: nt('m2'), cos: 0.5 }, { item: nt('m3'), cos: 0.2 }], 0.4);
assert.deepEqual(merged.rows.map((r) => r.id), ['k3', 'k1', 'k2', 'm1', 'm2'], 'keyword hits first, one that meaning also found moves up, meaning-only follow, closest first');
assert.deepEqual([...merged.byMeaning].sort(), ['m1', 'm2'], 'only meaning-only notes are labelled');
assert.equal(merged.rows.some((r) => r.id === 'm3'), false, 'a meaning hit under the bar is dropped');
assert.equal(new Set(merged.rows.map((r) => r.id)).size, merged.rows.length, 'a note in both lists appears once');
assert.deepEqual(mergeResults([nt('a'), nt('b')], [], 0.4).rows.map((r) => r.id), ['a', 'b'], 'no meaning hits: the keyword results as they were');
assert.deepEqual(mergeResults([], [{ item: nt('x'), cos: 0.9 }], 0.4).rows.map((r) => r.id), ['x'], 'meaning alone can fill the results');

// --- bringing old notes back ---
const DAYMS = 86_400_000;
const nn = (id: string, ageDays: number) => ({ id, created_at: 1_800_000_000_000 - ageDays * DAYMS });
const me2 = nn('me', 0);
const cands = [nn('old1', 100), nn('old2', 45), nn('recent', 5), nn('exact30', 30), nn('linked', 200), nn('gone', 90), nn('me', 0)];
const scores = [0.5, 0.9, 0.99, 0.7, 0.95, 0.8, 1].map((score, i) => ({ item: cands[i], score }));
assert.deepEqual(olderRelated(me2, scores, new Set(['linked', 'gone'])).map((n) => n.id), ['old2', 'exact30', 'old1'], 'at least 30 days older, closest first, linked and dismissed left out, never itself');
assert.deepEqual(olderRelated(me2, scores, new Set(), 30, 2).map((n) => n.id), ['linked', 'old2'], 'at most the number asked for');
assert.deepEqual([...pairKeys('b', ['a', 'c'])].sort(), ['a:b', 'b:c'], 'pair keys put the smaller id first');
assert.equal(longEnoughToRepeat('Buy milk now'), false);
assert.equal(longEnoughToRepeat('Buy milk and eggs'), true);
assert.equal(likelyRepeat([{ id: 'x', cos: 0.95 }, { id: 'y', cos: 0.7 }, { id: 'me', cos: 1 }], 0.88, 'me'), 'x', 'closest at or above the bar, not itself');
assert.equal(likelyRepeat([{ id: 'y', cos: 0.7 }], 0.88, 'me'), null, 'an unrelated note shows nothing');
const uv = (...x: number[]) => Float32Array.from(x.map((v) => v / Math.hypot(...x)));
const nowT = 1_800_000_000_000;
const notes3 = [nn('new', 1), nn('older', 40), nn('other', 60), nn('week', 3)];
const vecs3 = new Map([['new', uv(1, 0)], ['older', uv(1, 0.1)], ['other', uv(0, 1)], ['week', uv(1, 0)]]);
const dotf = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0);
assert.equal(olderForRecent(notes3, vecs3, nowT, 0.4, dotf)?.id, 'older', 'an old note close to something just written; a 3-day-old one is not old enough');
assert.equal(olderForRecent(notes3, vecs3, nowT, 0.999, dotf), null, 'nothing close enough: nothing');
assert.equal(olderForRecent(notes3, new Map(), nowT, 0.4, dotf), null, 'no vectors: nothing');
assert.equal(olderForRecent(notes3, vecs3, nowT, 0.4, dotf)?.id, olderForRecent([...notes3].reverse(), vecs3, nowT, 0.4, dotf)?.id, 'the same data gives the same pick whatever the order');

// --- suggested tags ---
const tg = new Map<string, string[]>([['n1', ['garden', 'plants']], ['n2', ['garden']], ['n3', ['garden', '@Meera']], ['n4', ['work']], ['n5', ['plants']], ['n6', ['@Asha']]]);
const base = { tagsOf: tg, own: [] as string[], words: 'dig the beds', dismissed: [] as string[], taggedNotes: 20, bar: 0.4 };
const near = [{ id: 'n1', score: 0.8 }, { id: 'n2', score: 0.7 }, { id: 'n3', score: 0.6 }, { id: 'n4', score: 0.5 }, { id: 'n5', score: 0.45 }, { id: 'n6', score: 0.41 }];
assert.deepEqual(suggestTags({ ...base, neighbours: near }), ['garden', 'plants'], 'tags voted for by two notes or more, strongest first; @people left out');
assert.deepEqual(suggestTags({ ...base, neighbours: near, own: ['Garden'] }), ['plants'], 'a tag the note has is not suggested, whatever its capitals');
assert.deepEqual(suggestTags({ ...base, neighbours: near, dismissed: ['plants'] }), ['garden'], 'a refused tag stays away');
assert.deepEqual(suggestTags({ ...base, neighbours: [{ id: 'n3', score: 0.9 }], words: 'dig beds with meera' }), ['@Meera', 'garden'], 'an @person whose name is in the note may be suggested');
assert.deepEqual(suggestTags({ ...base, neighbours: [{ id: 'n3', score: 0.9 }] }), ['garden'], 'and is not when the name is not there');
assert.deepEqual(suggestTags({ ...base, neighbours: [{ id: 'n4', score: 0.5 }] }), [], 'one ordinary neighbour is not enough');
assert.deepEqual(suggestTags({ ...base, neighbours: [{ id: 'n4', score: 0.9 }] }), ['work'], 'one very close neighbour is');
assert.deepEqual(suggestTags({ ...base, neighbours: near, bar: 0.9 }), [], 'neighbours under the bar do not vote');
assert.deepEqual(suggestTags({ ...base, neighbours: near, taggedNotes: 9 }), [], 'too few tagged notes to learn from: nothing');
assert.equal(suggestTags({ ...base, neighbours: Array.from({ length: 10 }, (_, i) => ({ id: 'n1', score: 0.9 - i * 0.01 })) }).length <= 3, true, 'at most three');
let dis = addDismissed({}, 'a', 'x');
dis = addDismissed(dis, 'a', 'y');
assert.deepEqual(dis, { a: ['x', 'y'] });
for (let i = 0; i < 300; i++) dis = addDismissed(dis, `note${i}`, 't');
assert.equal(Object.keys(dis).length, 200, 'the list of refusals is capped');
assert.deepEqual(parseDismissed('{"a":["x",3]}'), { a: ['x'] });
assert.deepEqual(parseDismissed('nonsense'), {});

// --- key points ---
const longNote = [
  'The garden project needs a plan before spring arrives and the soil warms.',
  'Yesterday the bus was late again.',
  'For the garden project the beds must be dug, the compost turned and the seeds ordered.',
  'Lunch was fine.',
  'The main garden project risk is frost, so the seedlings need cover until May.',
  'Someone mentioned a film.',
  'Budget for the garden project is small, so reuse old pots and share seeds with neighbours.',
  'The train to the city was crowded and the coffee at the station tasted burnt this morning.',
  'My cousin called about a wedding next year and asked what to wear to it.',
  'The neighbour is repainting the fence a very bright shade of green again.',
].join(' ');
assert.deepEqual(splitSentences('One thing. Two things! Three? चार बातें। पाँच\nsix'), ['One thing.', 'Two things!', 'Three?', 'चार बातें।', 'पाँच', 'six'], 'splits at . ! ? the Hindi full stop and line breaks');
const picked = keyPoints(longNote);
assert.ok(picked.length >= 1 && picked.length <= 3, `up to three points, got ${picked.length}`);
assert.ok(picked.every((p) => longNote.includes(p)), 'every point is the note\'s own words');
assert.ok(picked.every((p) => /garden project/i.test(p)), 'the main-topic sentences are picked, not the asides');
assert.deepEqual(picked.map((p) => longNote.indexOf(p)), [...picked.map((p) => longNote.indexOf(p))].sort((a, b) => a - b), 'in the order written');
assert.deepEqual(keyPoints(longNote), picked, 'the same input always gives the same output');
assert.deepEqual(keyPoints('Short note. Only two sentences here.'), [], 'a short note shows nothing');
assert.deepEqual(keyPoints(Array.from({ length: 6 }, () => 'Tiny line.').join(' ')), [], 'enough sentences but under the length: nothing');
const flat = Array.from({ length: 8 }, (_, i) => `Entirely different topic number ${'abcdefgh'[i]} about ${['bread', 'trains', 'lakes', 'chess', 'tea', 'rain', 'maps', 'jazz'][i]} and nothing else here today.`).join(' ');
assert.deepEqual(keyPoints(flat), [], 'when nothing stands out, nothing');
const hindi = 'आज बगीचे की योजना बनानी है और बीज मँगवाने हैं। बस देर से आई। बगीचे की योजना के लिए क्यारियाँ खोदनी हैं और खाद डालनी है। खाना ठीक था। बगीचे की योजना में सबसे बड़ा ख़तरा पाला है, इसलिए पौधों को ढकना होगा। किसी ने फ़िल्म की बात की। बगीचे की योजना का बजट छोटा है इसलिए पुराने गमले दोबारा इस्तेमाल करेंगे और बीज बाँट लेंगे।';
assert.ok(splitSentences(hindi).length === 7, 'the Hindi full stop splits');
const sv = (...x: number[]) => Float32Array.from(x.map((v) => v / Math.hypot(...x)));
const asides = [sv(0, 1, 0), sv(0, 0, 1), sv(-1, 0, 0), sv(0, -1, 0), sv(0, 0, -1), sv(0, 1, 1)];
let asideAt = 0;
const sentVecs = splitSentences(longNote).map((_, i) => ([0, 2, 4, 6].includes(i) ? sv(1, 0.1, 0.1) : asides[asideAt++ % asides.length]));
const withMeaning = keyPoints(longNote, { vecs: sentVecs });
assert.ok(withMeaning.length >= 1 && withMeaning.every((p) => /garden project/i.test(p)), 'by meaning, sentences near the middle');
const gk = groupKeyPoints([
  { id: 'g1', text: 'The sourdough starter needs feeding every night. Bread rises slowly.' },
  { id: 'g2', text: 'Sourdough starter feeding goes best at night with rye flour. Unrelated words follow here.' },
  { id: 'g3', text: 'Feeding the starter nightly keeps the sourdough active for baking.' },
]);
assert.ok(gk.length >= 2 && new Set(gk.map((g) => g.id)).size === gk.length, 'a group gives sentences from different notes');
assert.deepEqual(groupKeyPoints([{ id: 'only', text: 'One note alone cannot give a group summary at all.' }]), [], 'one note is not a group');

// --- a voice note across pauses ---
assert.equal(joinSections([], ' hello there '), 'hello there', 'one stretch reads as it did before');
assert.equal(joinSections(['first part', '  '], 'second part'), 'first part\n\nsecond part', 'a pause starts a new paragraph, empty parts dropped');
assert.equal(joinSections(['only before'], ''), 'only before');
const wav = (samples: number[], rate = 16000): Uint8Array => {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  [...'RIFF'].forEach((ch, i) => (out[i] = ch.charCodeAt(0)));
  v.setUint32(4, 36 + samples.length * 2, true);
  [...'WAVEfmt '].forEach((ch, i) => (out[8 + i] = ch.charCodeAt(0)));
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  [...'data'].forEach((ch, i) => (out[36 + i] = ch.charCodeAt(0)));
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return out;
};
const joined = joinWav([wav([1, 2, 3]), wav([4, 5])])!;
const jv = new DataView(joined.buffer);
assert.equal(joined.length, 44 + 10, 'one header, all the sound');
assert.equal(jv.getUint32(40, true), 10);
assert.equal(jv.getUint32(4, true), joined.length - 8);
assert.deepEqual([0, 1, 2, 3, 4].map((i) => jv.getInt16(44 + i * 2, true)), [1, 2, 3, 4, 5], 'the pieces play in order');
assert.equal(joinWav([wav([1], 16000), wav([2], 44100)]), null, 'pieces recorded differently are not joined');
assert.equal(joinWav([wav([1]), new Uint8Array([1, 2, 3])]), null, 'something that is not a WAV is not joined');
assert.equal(joinWav([]), null);
const cut = wav([1, 2, 3, 4]).subarray(0, 44 + 6);
new DataView(cut.buffer, cut.byteOffset).setUint32(40, 8, true); // claims 8 bytes, has 6
assert.equal(joinWav([cut])!.length, 44 + 6, 'a file cut off while writing keeps what is there');
assert.equal(clampSeek(-3, 60), 0);
assert.equal(clampSeek(75, 60), 60);
assert.equal(clampSeek(12, 60), 12);
assert.equal(clampSeek(12, 0), 0);
assert.deepEqual([1, 1.25, 1.5, 2].map(nextSpeed), [1.25, 1.5, 2, 1]);

// --- check boxes inside notes ---
const boxes = '<html><h2>Before we go</h2><ul data-type="checkbox"><li checked>Book <b>train</b></li><li>Rent a scooter</li><li></li></ul><ul><li>not a box</li></ul><ul data-type="checkbox"><li>Offline maps</li></ul></html>';
assert.deepEqual(checkItems(boxes), [
  { index: 0, text: 'Book train', done: true },
  { index: 1, text: 'Rent a scooter', done: false },
  { index: 3, text: 'Offline maps', done: false },
]);
const ticked = toggleCheck(boxes, 1, true);
assert.equal(ticked, boxes.replace('<li>Rent a scooter</li>', '<li checked>Rent a scooter</li>'), 'only that box changes');
assert.equal(toggleCheck(ticked, 1, false), boxes, 'ticking and unticking gives the note back unchanged');
assert.equal(toggleCheck(boxes, 0, false), boxes.replace('<li checked>', '<li>'));
assert.equal(toggleCheck(boxes, 3, true).endsWith('<li checked>Offline maps</li></ul></html>'), true);
assert.deepEqual(progress([boxes, null, '<html><p>none</p></html>']), { done: 1, total: 3, next: 'Rent a scooter' });
assert.deepEqual(checkItems('<html><ul><li checked>plain list</li></ul></html>'), [], 'an ordinary list is not check boxes');

// --- remember this, on this day, surprise, milestones, the month ---
const first = firstRecall(noon);
assert.deepEqual(first, { step: 0, at: at(2026, 10, 17) });
assert.deepEqual(nextRecall(0, noon), { step: 1, at: at(2026, 10, 19) });
assert.deepEqual(nextRecall(3, noon), { step: 4, at: at(2027, 0, 15) });
assert.equal(nextRecall(4, noon), null, 'after the fifth showing it stops');
assert.equal(nextRecall(DECISION_STEP, noon), null, 'a decision comes back once');
assert.equal(decisionRecall(noon).at, at(2027, 1, 14));
assert.deepEqual(dueRecalls([{ id: 'x', recall_step: 0, recall_at: noon - 5 }, { id: 'y', recall_step: 1, recall_at: noon + 5 }, { id: 'z', recall_step: null, recall_at: null }, { id: 'w', recall_step: 2, recall_at: noon - 50 }], noon).map((t) => t.id), ['w', 'x']);
const past = [{ id: 'm1', created_at: at(2026, 9, 16, 8) }, { id: 'y1', created_at: at(2025, 10, 16, 23) }, { id: 'no', created_at: at(2026, 9, 15) }];
assert.equal(onThisDay(past, noon)?.thought.id, 'y1', 'the furthest back wins');
assert.equal(onThisDay(past.slice(0, 1), noon)?.ago, 'A month ago today');
assert.equal(onThisDay(past.slice(2), noon), null);
assert.equal(onThisDay([{ id: 'x', created_at: at(2026, 2, 1) }], at(2026, 2, 31, 12)), null, 'the 31st has no match in a shorter month');
assert.equal(surprise(past, 0.99, noon)?.id, 'no');
assert.equal(surprise([], 0.5, noon), null);
assert.equal(milestone(100, 3, [])?.key, 'notes-100');
assert.equal(milestone(100, 3, ['notes-10', 'notes-50', 'notes-100']), null, 'each milestone shows once');
assert.equal(milestone(12, 7, ['notes-10'])?.text, '7 days in a row.');
const month = monthRecap(
  [
    { id: 'a', created_at: at(2026, 10, 2), updated_at: at(2026, 10, 2) },
    { id: 'b', created_at: at(2026, 10, 3) },
    { id: 'c', created_at: at(2026, 10, 3, 15), todo: 1, done_at: at(2026, 10, 5) },
    { id: 'd', created_at: at(2026, 10, 4) },
    { id: 'e', created_at: at(2026, 9, 30), todo: 1, done_at: at(2026, 10, 1) },
  ],
  (id) => (id === 'a' ? null : 'Sourdough'),
  noon,
);
assert.equal(month.notes, 4);
assert.equal(month.done, 2);
assert.equal(month.days, 3);
assert.deepEqual(month.busiest, { day: at(2026, 10, 3, 0), count: 2 });
assert.equal(month.longestStreak, 3);
assert.deepEqual(month.topGroup, { name: 'Sourdough', count: 3 });
assert.equal(month.forgotten, 'a');
assert.equal(monthRecap([], () => null, noon, -1).label.includes('October'), true);
let habit = { id: 'h', name: 'Read', days: [] as number[] };
assert.equal(habitDoneToday(habit, noon), false);
habit = toggleHabit(habit, noon - 86_400_000);
habit = toggleHabit(habit, noon);
assert.equal(habitStreak(habit, noon), 2);
assert.equal(habitStreak(toggleHabit(habit, noon), noon), 1, 'unticking today keeps the streak that ran through yesterday');
assert.equal(habitStreak(habit, noon + 3 * 86_400_000), 0);

// --- names and projects follow a group's members ---
const g = (id: string, members: string[]) => ({ id, name: id, members, tone: 0, near: [], newest: 0 });
const proj = (id: string, members: string[]) => ({ id, name: `P${id}`, goal: null, due_at: null, members, notif_id: null });
const carried = matchProjects([g('g1', ['a', 'b', 'c', 'x']), g('g2', ['d', 'e'])], [proj('1', ['a', 'b', 'c']), proj('2', ['d', 'e', 'f', 'q']), proj('3', ['a', 'b'])]);
assert.equal(carried.get('g1')?.id, '1', 'the name stays when new thoughts join, and the larger overlap wins a group');
assert.equal(carried.has('g2'), false, 'half the members is not "most of them"');
assert.deepEqual(orphaned([g('g1', ['a', 'b', 'c'])], [proj('1', ['a', 'b', 'c']), proj('9', ['zz'])]).map((p) => p.id), ['9']);
assert.equal(matchProjects([g('gA', ['a', 'b']), g('gB', ['c'])], [proj('1', ['a', 'b', 'c'])]).get('gA')?.id, '1', 'after a split the name follows the larger part');
assert.equal(dueIn(noon + 5 * 86_400_000, noon), 'Due in 5 days');
assert.equal(dueIn(noon - 86_400_000, noon), 'A day past its date');

// --- Markdown out and in, Google Keep in ---
const md = htmlToMarkdown('<html><h2>Plan</h2><p>Some <b>bold</b> and <i>slanted</i> &amp; more</p><ul data-type="checkbox"><li checked>One</li><li>Two</li></ul><ol><li>First</li><li>Second</li></ol><blockquote>Said</blockquote></html>');
assert.equal(md, '## Plan\n\nSome **bold** and *slanted* & more\n\n- [x] One\n- [ ] Two\n\n1. First\n2. Second\n\n> Said');
assert.equal(htmlToMarkdown(markdownToHtml(md)), md, 'Markdown survives a round trip through the editor format');
const file = noteToMarkdown({ title: 'Hampi trip', body: 'plain', body_html: null, url: null, created_at: Date.UTC(2026, 0, 2), tags: ['travel', '@meera'], links: ['Pack list'] });
assert.equal(file, '---\ncreated: 2026-01-02T00:00:00.000Z\ntags: [travel, @meera]\n---\n\n# Hampi trip\n\nplain\n\n## Linked\n\n- [[Pack list]]\n');
const back = parseTextFile('Hampi trip.md', file);
assert.deepEqual(back, { title: 'Hampi trip', body: 'plain', html: null, tags: ['travel', '@meera'], created_at: Date.UTC(2026, 0, 2) });
assert.equal(parseTextFile('notes/Shopping.txt', 'milk\neggs')?.title, 'Shopping');
assert.equal(parseTextFile('a.md', '# Title\n\n- [ ] one\n- [x] two')?.html, '<html><ul data-type="checkbox"><li>one</li><li checked>two</li></ul></html>');
assert.equal(parseTextFile('.md', '   '), null);
assert.deepEqual(fileNames(['A/B', 'a b', '', 'A:B']), ['A B', 'a b 2', 'Untitled', 'A B 3']);
const keep = parseKeep(JSON.stringify({ title: 'Shop', listContent: [{ text: 'Milk', isChecked: true }, { text: 'Eggs <6>', isChecked: false }], labels: [{ name: 'home' }], createdTimestampUsec: 1700000000000000 }));
assert.deepEqual(keep, { title: 'Shop', body: 'Milk\nEggs <6>', html: '<html><ul data-type="checkbox"><li checked>Milk</li><li>Eggs &lt;6&gt;</li></ul></html>', tags: ['home'], created_at: 1700000000000 });
assert.equal(parseKeep(JSON.stringify({ title: 'x', textContent: 'y', isTrashed: true })), null, "notes in Keep's bin are left behind");
assert.equal(parseKeep('{"app":"engram"}'), null);
assert.equal(parseKeep('not json'), null);

// --- [[links]], @people, English or not, near-duplicates ---
assert.deepEqual(wikiLinks('See [[Pack list]] and [[Hampi trip|the trip]], again [[Pack list]]. Not [[]] or [[a\nb]].'), ['Pack list', 'Hampi trip']);
assert.equal(renameWikiLink('See [[pack list]] and [[Pack list|mine]]', 'Pack list', 'Packing'), 'See [[Packing]] and [[Packing|mine]]');
assert.deepEqual(peopleIn('Ask @Meera and (@sam_k), not me@example.com or @ alone'), ['@meera', '@sam_k']);
assert.equal(looksEnglish('Call the bank about the new card'), true);
assert.equal(looksEnglish('Milk'), true, 'a word or two is taken as English');
assert.equal(looksEnglish('कल बैंक जाना है'), false);
assert.equal(looksEnglish('Acheter du pain et des œufs pour demain matin'), false);
assert.equal(looksEnglish('Comprar pan y huevos para manana temprano'), false, 'Latin letters with no common English word are sent to the translator');
assert.equal(looksEnglish('https://example.com 42'), true);
assert.equal(nearDuplicate('Sourdough crumb was too dense, try a longer proof', [{ id: 'a', text: 'Hampi trip' }, { id: 'b', text: 'sourdough crumb too dense: try longer proof' }])?.id, 'b');
assert.equal(nearDuplicate('Sourdough crumb was too dense', [{ id: 'b', text: 'Sourdough starter needs feeding tonight' }]), null);
assert.equal(nearDuplicate('Milk', [{ id: 'b', text: 'Milk' }]), null, 'too short to call a repeat');

// --- link suggestions ---
const linkedNow = new Set(all.map((l) => `${l.a}:${l.b}`));
const maybe = nearMisses(docs, linkedNow);
assert.ok(maybe.every((m) => !linkedNow.has(`${m.a}:${m.b}`) && m.a < m.b), 'suggestions never repeat a link that exists');
if (maybe.length > 0) assert.equal(nearMisses(docs, new Set([...linkedNow, `${maybe[0].a}:${maybe[0].b}`])).some((m) => m.a === maybe[0].a && m.b === maybe[0].b), false, 'a dismissed pair is not suggested again');

// --- ask your notes: the plain parts ---
assert.deepEqual(questionTerms('What did I decide about the Hampi trip?'), ['decide', 'hampi', 'trip']);
assert.deepEqual(questionTerms('the of and'), []);
assert.equal(askPrompt(' When is it? ', [{ id: 'a', title: 'Trip', text: 'January', when: '2 days ago' }]), 'Notes:\n\n[1] Trip (2 days ago)\nJanuary\n\nQuestion: When is it?');
assert.equal(cleanAnswer('<think>hmm</think> January [1]<|im_end|>'), 'January [1]');
assert.equal(cleanAnswer('<think>still thinking'), '', 'an unfinished thought is not shown');
assert.deepEqual(citedNumbers('January [2], by train [1] [2] [9]', 3), [2, 1]);

async function localChecks(): Promise<void> {
  const db = nodeDb();
  await repo.prepare(db);
  const a = await repo.insertThought(db, { id: 'a', kind: 'text', title: 'Pack list', body: 'power bank, hat', created_at: 1 });
  await repo.insertThought(db, { id: 'b', kind: 'image', body: '', media_path: 'file:///x.png', created_at: 2 });
  await repo.insertThought(db, { id: 'c', kind: 'text', title: 'Trip', body: 'see [[Pack list]]', created_at: 3 });
  await repo.upsertLink(db, 'a', 'c', 'auto', 0.5);

  // Words read from a picture are searchable and belong to the picture.
  assert.deepEqual((await repo.imagesNotRead(db)).map((r) => r.id), ['b']);
  await repo.saveImageText(db, 'b', 'RECEIPT Total 420 rupees');
  assert.deepEqual((await repo.searchThoughts(db, 'receipt')).map((t) => t.id), ['b']);
  assert.equal((await repo.getThought(db, 'b'))?.seen_text, 'RECEIPT Total 420 rupees');
  assert.deepEqual(await repo.imagesNotRead(db), []);

  // [[links]] find their note by title; mentions are found for renaming.
  assert.equal((await repo.findByTitle(db, 'pack LIST'))?.id, 'a');
  assert.deepEqual((await repo.mentioning(db, 'Pack list')).map((t) => t.id), ['c']);

  // Pinning and parking are this phone's own; they are not queued for the cloud.
  repo.setTracking(true);
  await repo.setPinned(db, 'a', true);
  await repo.setRecall(db, 'a', 0, 99);
  await repo.setList(db, 'a', 'someday');
  await repo.addFocus(db, 'a', 25);
  await repo.addFocus(db, 'a', 5);
  await repo.trashThought(db, 'c');
  assert.equal(await repo.outboxCount(db), 0, 'local marks record nothing for sending');
  repo.setTracking(false);
  const marked = (await repo.getThought(db, 'a'))!;
  assert.ok(marked.pinned);
  assert.equal(marked.recall_at, 99);
  assert.equal(marked.list, 'someday');
  assert.equal(marked.focus_min, 30);
  assert.equal(a.pinned, null);

  // The trash: out of every list and search, links kept, back as it was on restore.
  assert.deepEqual((await repo.listThoughts(db)).map((t) => t.id), ['b', 'a']);
  assert.deepEqual(await repo.searchThoughts(db, 'trip'), []);
  assert.deepEqual(await repo.neighboursOf(db, 'a'), []);
  assert.equal(await repo.countThoughts(db), 2);
  assert.deepEqual((await repo.listTrash(db)).map((t) => t.id), ['c']);
  assert.deepEqual(await repo.listTrash(db, 5), [], 'nothing is old enough to throw away yet');
  await repo.restoreThought(db, 'c');
  assert.deepEqual((await repo.searchThoughts(db, 'trip')).map((t) => t.id), ['c']);
  assert.deepEqual((await repo.neighboursOf(db, 'a')).map((t) => t.id), ['c']);

  // A pair marked unrelated loses its automatic link and is remembered.
  await repo.dismissPair(db, 'c', 'a');
  assert.deepEqual(await repo.neighboursOf(db, 'a'), []);
  assert.deepEqual([...(await repo.dismissedPairs(db))], ['a:c']);

  // What the person said about a group is stored once and updated in place.
  const pid = await repo.saveProject(db, { name: 'Hampi', goal: null, due_at: null, members: ['a', 'c'], notif_id: null });
  await repo.saveProject(db, { id: pid, name: 'Hampi in January', goal: 'Go', due_at: 5, members: ['a', 'c', 'b'], notif_id: null });
  assert.deepEqual(await repo.listProjects(db), [{ id: pid, name: 'Hampi in January', goal: 'Go', due_at: 5, members: ['a', 'c', 'b'], notif_id: null }]);
  await repo.deleteProject(db, pid);
  assert.deepEqual(await repo.listProjects(db), []);

  await repo.deleteThought(db, 'b');
  assert.equal((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM image_text'))!.n, 0, 'a deleted picture takes its words with it');
}

// Translation: every key reaches Android with a value, and the summary never contradicts itself.
assert.ok(Object.values(translateArgs(['hola'])).every((v) => v !== undefined && v !== null), 'no key is undefined');
assert.equal(translateArgs(['x']).sourceLangCode, 'auto');
assert.equal(runSummary({ made: 0, checked: 3, failed: 0, problem: null }), 'On. None of your notes needed translating.');
const oneFailed = runSummary({ made: 0, checked: 0, failed: 1, problem: { kind: 'other', message: 'Cannot convert [object Object] to a Kotlin type' } });
assert.match(oneFailed, /^On\. Nothing was translated\. 1 note could not be translated\./);
assert.doesNotMatch(oneFailed, /needed translating|Kotlin/, 'no contradiction and no raw error');
assert.match(runSummary({ made: 2, checked: 2, failed: 1, problem: { kind: 'pack', message: 'x' } }), /2 notes have an English version now\. 1 note could not .* language pack/);

// --- reporting a problem (#75) ---
{
  assert.equal(versionLine({ app: '0.17.0', android: '16', api: 36 }), 'Engram 0.17.0, Android 16 (API 36)');
  assert.equal(versionLine({ app: '0.17.0', api: 36 }), 'Engram 0.17.0, Android API 36');
  const url = reportUrl({ app: '0.17.0', android: '16', api: 36 });
  assert.ok(url.startsWith('mailto:contact@engrm.app?subject=A%20problem%20in%20Engram%200.17.0&body='));
  assert.ok(!url.includes('+') && !/\s/.test(url), 'spaces as %20, which every mail app reads');
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.equal(body.split('\r\n').pop(), 'Engram 0.17.0, Android 16 (API 36)', 'the versions are the last line, and nothing follows them');
  const crash = reportUrl({ app: '0.17.0' }, 'TypeError: a & b = 50%');
  assert.ok(decodeURIComponent(crash.split('&body=')[1]).endsWith('TypeError: a & b = 50%'), 'an & or % in the details does not cut the email short');
}

// --- open source licenses: every library the app depends on is listed with its text ---
{
  const { items, texts } = JSON.parse(readFileSync('src/lib/licenses.json', 'utf8')) as { items: { name: string; license: string; texts: number[] }[]; texts: string[] };
  const listed = new Set(items.map((l) => l.name));
  // Build settings and the development menu are not in the app people install.
  const notShipped = new Set(['expo-build-properties', 'expo-dev-client']);
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
  for (const name of Object.keys(dependencies)) assert.ok(listed.has(name) || notShipped.has(name), `${name} is not in the license list: run npm run licenses`);
  for (const l of items) {
    assert.ok(l.license && l.texts.length > 0, `${l.name} has no license`);
    for (const n of l.texts) assert.ok(texts[n]?.length > 100, `${l.name} has no license text`);
  }
}

// --- the backup warning on Today (#76) ---
{
  const now = Date.UTC(2026, 11, 24);
  const ok = { weeklyOn: true, last: now - 3 * DAY, failure: null, notes: 40, googleOn: true, googleBig: false, hidden: {}, now, day: () => '1 December' };
  const failure = { at: now, message: 'not writable' };
  assert.equal(backupWarning(ok), null, 'nothing while backups work');
  assert.equal(backupWarning({ ...ok, weeklyOn: false, last: 0, googleOn: false }), null, 'nothing for someone with no backups');
  assert.equal(backupWarning({ ...ok, weeklyOn: false, last: now - 90 * DAY, failure }), null, 'an old failure does not nag once it is switched off');
  assert.equal(backupWarning({ ...ok, failure })?.kind, 'weekly');
  assert.ok(backupWarning({ ...ok, failure })?.body.includes('The last backup is from 1 December.'));
  assert.ok(backupWarning({ ...ok, last: 0, failure })?.body.includes('No backup has been written yet.'));
  assert.equal(backupWarning({ ...ok, last: now - 8 * DAY }), null, 'a day late is not a problem yet');
  assert.equal(backupWarning({ ...ok, last: now - 11 * DAY })?.kind, 'weekly', 'well over a week old');
  assert.equal(backupWarning({ ...ok, last: now - 11 * DAY, notes: 0 }), null, 'with no notes there is nothing to back up');
  assert.equal(backupWarning({ ...ok, googleBig: true })?.kind, 'google');
  assert.equal(backupWarning({ ...ok, googleBig: true, googleOn: false }), null);
  assert.equal(backupWarning({ ...ok, googleBig: true, failure })?.kind, 'weekly', 'one card at a time, the folder first');

  // "Not now" hides that card for a while, and only that one.
  const hidden = parseHidden(hide({}, 'weekly', now));
  assert.equal(backupWarning({ ...ok, failure, hidden }), null);
  assert.equal(backupWarning({ ...ok, failure, hidden, now: now + 6 * DAY }), null);
  assert.equal(backupWarning({ ...ok, failure, hidden, now: now + 8 * DAY })?.kind, 'weekly', 'back if it still fails');
  assert.equal(backupWarning({ ...ok, failure, hidden, googleBig: true })?.kind, 'google');
  assert.equal(backupWarning({ ...ok, failure, hidden, now: now - 400 * DAY })?.kind, 'weekly', 'a clock put right does not hide it for a year');
  assert.equal(backupWarning({ ...ok, failure, googleBig: true, hidden: parseHidden(hide(hidden, 'google', now)) }), null, 'both can be hidden at once');
  assert.deepEqual(parseHidden('nonsense'), {});
  assert.deepEqual(parseHidden('{"weekly":"soon","other":5}'), {});

  assert.ok(weeklyDue(0, now, 1));
  assert.ok(!weeklyDue(now - 6 * DAY, now, 1));
  assert.ok(weeklyDue(now - 7 * DAY, now, 1));
  assert.ok(!weeklyDue(0, now, 0), 'nothing to write');
  assert.ok(weeklyDue(now + 300 * DAY, now, 1), 'a last backup dated in the future does not stop new ones');
  assert.deepEqual(parseFailure(JSON.stringify(failure)), failure);
  assert.equal(parseFailure(''), null);
  assert.equal(parseFailure('{'), null);
}

// --- the language model is in memory only while Engram is on screen (#68) ---
async function keeperChecks() {
  let made = 0;
  let gone = 0;
  const log: boolean[] = [];
  let letMake: (() => void) | null = null;
  let slow = false;
  const keeper = new ModelKeeper(
    async () => {
      if (slow) await new Promise<void>((r) => (letMake = r));
      made += 1;
      const n = made;
      return { n, dispose: () => void (gone += 1) };
    },
    (loaded) => log.push(loaded),
  );
  assert.equal(await keeper.use(async () => 'x'), null, 'nothing to use before it is loaded');
  await Promise.all([keeper.load(), keeper.load()]);
  assert.equal(made, 1, 'two asks load it once');
  assert.equal(await keeper.use(async (m) => m.n), 1);

  // Hidden while it works: it goes only when the work is done, and takes no new work meanwhile.
  let finish: () => void = () => {};
  const work = keeper.use(() => new Promise<string>((r) => (finish = () => r('done'))));
  keeper.hide();
  assert.equal(gone, 0, 'never let go in the middle of its work');
  assert.equal(keeper.ready, false);
  assert.equal(await keeper.use(async () => 'new'), null);
  finish();
  assert.equal(await work, 'done');
  assert.equal(gone, 1);
  await keeper.load();
  assert.equal(made, 1, 'not loaded while hidden');

  keeper.show();
  assert.equal(keeper.ready, false, 'back, but only a load brings it in');
  await keeper.load();
  assert.equal(made, 2);

  // Left and back before its work ended: it stays.
  const stays = keeper.use(() => new Promise<string>((r) => (finish = () => r('done'))));
  keeper.hide();
  keeper.show();
  finish();
  assert.equal(await stays, 'done');
  assert.equal(gone, 1);
  assert.ok(keeper.ready);

  // Hidden while it loads: it goes as soon as it arrives.
  keeper.hide();
  keeper.show();
  assert.equal(gone, 2);
  slow = true;
  const loading = keeper.load();
  keeper.hide();
  letMake!();
  await loading;
  assert.equal(gone, 3);
  assert.equal(keeper.ready, false);
  slow = false;

  // Switched off, then on again.
  keeper.show();
  await keeper.load();
  keeper.drop();
  assert.equal(gone, 4);
  await keeper.load();
  assert.ok(keeper.ready, 'switching on again loads it');
  assert.deepEqual(log, [true, false, true, false, false, true, false, true]);

  const broken = new ModelKeeper<{ dispose: () => void }>(async () => {
    throw new Error('no model');
  });
  await assert.rejects(broken.load(), /no model/);
  await assert.rejects(broken.load(), /no model/, 'a failed load can be tried again');
}

// --- the note or notebook widget (#77) ---
{
  const list = '<html><p>Before Saturday</p><ul data-type="checkbox"><li checked>Milk &amp; eggs</li><li>Bread</li><li></li></ul><ul><li>one</li></ul><ol><li>first</li><li><b>second</b></li></ol><p><img src="file:///x/media/a.jpg" /></p><p>End</p></html>';
  assert.deepEqual(noteLines(list, 'ignored'), [
    { text: 'Before Saturday' },
    { text: 'Milk & eggs', box: 'done' },
    { text: 'Bread', box: 'open' },
    { text: '• one' },
    { text: '1. first' },
    { text: '2. second' },
    { text: 'End' },
  ]);
  assert.deepEqual(noteLines(null, 'a\n\n  b  '), [{ text: 'a' }, { text: 'b' }]);
  assert.deepEqual(noteLines(null, ''), []);
  assert.equal(noteLines(null, 'x\n'.repeat(100)).length, 40, 'only as much as a widget can hold is kept');
  assert.ok(noteLines(null, 'word '.repeat(200))[0].text.endsWith('…'));

  const picks = parsePicks('{"12":{"kind":"note","id":"n1","at":5},"13":{"kind":"notebook","id":"inbox","at":5},"x":{"kind":"note","id":"n"},"14":{"kind":"file","id":"n"},"15":{"kind":"note"}}');
  assert.deepEqual(Object.keys(picks), ['12', '13'], 'two widgets, two choices; anything else is dropped');
  assert.deepEqual(parsePicks('not json'), {});
  assert.deepEqual(parsePicks(null), {});
  assert.deepEqual(Object.keys(prunePicks(picks, [13], 10 * 3_600_000)), ['13'], 'a removed widget is forgotten');
  assert.deepEqual(Object.keys(prunePicks(picks, [], 1000)), ['12', '13'], 'one just chosen may not be on the home screen yet');

  const ten = Array.from({ length: 10 }, (_, i) => `Thing ${i}`);
  assert.equal(howManyFit(ten, 250, 400), 10);
  const some = howManyFit(ten, 250, 180);
  assert.ok(some >= 3 && some < 10, `a small widget shows some, got ${some}`);
  assert.ok(howManyFit(ten, 250, 180, 1.5) < some, 'large text leaves room for fewer');
  assert.equal(howManyFit(ten, 250, 40), 1, 'never none');
  assert.equal(howManyFit([], 250, 180), 0);
  assert.ok(howManyFit(ten, 250, 180, 1, false) > some, 'no heading leaves room for more rows');

  const long = 'A first line that is far too long to be a heading on a widget';
  const named = (title: string | null, body: string) => headAndLines(title, title ?? body.split('\n')[0], noteLines(null, body));
  assert.deepEqual(named('Trip', 'Pack\nBook'), { title: 'Trip', lines: [{ text: 'Pack' }, { text: 'Book' }] });
  assert.deepEqual(named(null, 'Shopping\nMilk'), { title: 'Shopping', lines: [{ text: 'Milk' }] }, 'a short first line is the heading, said once');
  assert.deepEqual(named(null, `${long}\nMilk`), { title: '', lines: [{ text: long }, { text: 'Milk' }] }, 'a long first line keeps its words');
  assert.deepEqual(named(null, 'Milk'), { title: '', lines: [{ text: 'Milk' }] }, 'a one-line note is all rows');
  assert.deepEqual(headAndLines(null, 'Milk', [{ text: 'Milk', box: 'open' }, { text: 'Eggs' }]).lines.length, 2, 'a box is never a heading');
  assert.deepEqual(named('Trip', ''), { title: 'Trip', lines: [] });
  assert.equal(rowsFor('short', 250), 1);
  assert.equal(rowsFor('long '.repeat(100), 250), MAX_ROWS_EACH);
}

// --- new versions ---
{
  assert.deepEqual(parseVersion('v0.10.0-beta.5'), { major: 0, minor: 10, patch: 0 });
  assert.deepEqual(parseVersion('0.9.0'), { major: 0, minor: 9, patch: 0 });
  assert.equal(parseVersion('latest'), null);
  // Numbers, not strings: 0.10 is newer than 0.9.
  assert.ok(compareVersions(parseVersion('v0.10.0-beta.5')!, parseVersion('0.9.0')!) > 0);
  assert.equal(compareVersions(parseVersion('v0.10.0-beta.5')!, parseVersion('0.10.0')!), 0, 'the same release is not newer than itself');
  const rel = (tag: string, extra: object = {}) => ({ tag_name: tag, html_url: `https://github.com/pavitra14/engram/releases/tag/${tag}`, body: `## What's new\n- **Faster** [map](https://x.y)`, ...extra });
  const list = [rel('v0.9.0-beta.4'), rel('v0.12.0-beta.7', { prerelease: true }), rel('v0.11.0-beta.6'), rel('v0.10.0-beta.5'), rel('v0.13.0-beta.8', { draft: true })];
  const found = newerRelease(list, '0.9.0');
  assert.equal(found?.version, '0.11.0-beta.6', 'the newest published release, never a draft or pre-release');
  assert.equal(found?.notes, "What's new\n• Faster map");
  assert.equal(newerRelease(list, '0.11.0'), null, 'nothing when up to date');
  assert.equal(newerRelease([], '0.9.0'), null);
  // #74: an rc that lost its pre-release mark is still a test build, whatever the order.
  for (const tags of [['v0.16.0-rc.3', 'v0.16.0'], ['v0.16.0', 'v0.16.0-rc.3']])
    assert.equal(newerRelease(tags.map((t) => rel(t)), '0.15.0')?.version, '0.16.0', 'the final release, never its rc');
  assert.equal(newerRelease([rel('v0.17.0-rc.1'), rel('v0.17.0-alpha.2')], '0.16.0'), null, 'test builds alone are not offered');
  assert.ok(checkDue(null, 1000));
  assert.ok(!checkDue(1000, 1000 + CHECK_EVERY_MS - 1), 'once a day at most');
  assert.ok(checkDue(1000, 1000 + CHECK_EVERY_MS));
  assert.ok(checkDue(5000, 1000), 'a clock moved backwards does not block checking forever');
  assert.equal(channelFor('com.android.vending'), 'play');
  assert.equal(channelFor(null), 'github');
  assert.equal(channelFor('com.google.android.packageinstaller'), 'github');
  const notes = plainNotes('<!-- prerelease -->\n# Engram 0.10\n\nUse `Check now`.\n\n---\n\n* one\n* two');
  assert.equal(notes, 'Engram 0.10\n\nUse Check now.\n\n• one\n• two');
  assert.ok(plainNotes('line\n'.repeat(500), 100).endsWith('…'), 'long notes are shortened');
}

// --- words read from pictures ---
{
  const line = (text: string, top: number, block: number, strip = 0): OcrLine => ({ text, top, bottom: top + 40, block, strip });
  // Lines the picture wrapped inside one block become one paragraph, not one short line each.
  const wrapped = [
    line("You've stayed in the profession for the", 0, 1),
    line('wrong', 50, 1),
    line("reasons. If you've confused the low level", 100, 1),
    line('application with what the job is.', 150, 1),
  ];
  assert.deepEqual(paragraphsFromLines(wrapped), ["You've stayed in the profession for the wrong reasons. If you've confused the low level application with what the job is."]);
  // A new block is a new paragraph; blank lines are dropped.
  assert.deepEqual(paragraphsFromLines([line('One.', 0, 1), line('   ', 50, 2), line('Two.', 120, 3)]), ['One.', 'Two.']);
  // A paragraph cut by the edge between two strips is joined; a gap as big as a paragraph break is not.
  assert.deepEqual(paragraphsFromLines([line('First half of a', 1000, 1, 0), line('sentence that goes on.', 1050, 10001, 1)]), ['First half of a sentence that goes on.']);
  assert.deepEqual(paragraphsFromLines([line('End of one.', 1000, 1, 0), line('Start of another.', 1130, 10001, 1)]), ['End of one.', 'Start of another.']);
  // Without positions (the older call) the picture's own line breaks are still removed.
  assert.deepEqual(paragraphsFromBlocks(['for the\nwrong\nreasons.', '', 'Next block']), ['for the wrong reasons.', 'Next block']);
  assert.equal(joinParagraphs(['a', 'b']), 'a\n\nb');
  assert.equal(joinParagraphs(['x'.repeat(MAX_TEXT + 500)]).length, MAX_TEXT, 'only a runaway read is cut');
  // A page of fifty paragraphs is kept whole: the old 8,000-character cap would have lost most of it.
  const page = Array.from({ length: 50 }, (_, i) => `Paragraph ${i} ${'words '.repeat(40)}`.trim());
  assert.equal(joinParagraphs(page).split('\n\n').length, 50);
}

async function backupChecks(): Promise<void> {
  const a = nodeDb();
  await repo.prepare(a);
  await repo.insertThought(a, { id: 'p', kind: 'image', title: 'Receipt', body: '', media_path: 'file:///data/media/x.png', created_at: 1 });
  await repo.insertThought(a, { id: 'q', kind: 'text', title: 'Call the bank', body: 'about the card', created_at: 2 });
  await repo.insertThought(a, { id: 'r', kind: 'text', title: 'Old idea', body: '', created_at: 3 });
  await repo.setTodo(a, 'q', { remindAt: 9_000_000_000_000, notifId: 'alarm-here', repeat: 'monthly', repeatUntil: 9_100_000_000_000 });
  await repo.setPriority(a, 'q', true);
  await repo.setPinned(a, 'q', true);
  await repo.setRecall(a, 'q', 2, 77);
  await repo.setList(a, 'q', 'someday');
  await repo.addFocus(a, 'q', 25);
  await repo.trashThought(a, 'r');
  await repo.addTag(a, 'q', 'money');
  await repo.upsertLink(a, 'p', 'q', 'manual', 1);
  const work = await repo.createNotebook(a, 'Work', 2, 'nb-work');
  await repo.setNotebook(a, ['q'], work.id);

  const backup = parseBackup(JSON.stringify(await makeBackup(a, 5)));
  assert.equal(backup.thoughts.length, 3, 'the trash is in the backup too');
  assert.ok(backup.thoughts.every((t) => t.notif_id === null), 'alarm ids stay on the phone that made them');
  assert.throws(() => parseBackup('{"app":"other"}'), /not an Engram backup/);

  // Files are keyed by note id, so two files with one name cannot collide; old backups are still found by name.
  assert.equal(mediaKey({ id: 'p', media_path: 'file:///data/media/x.png' }), 'media/p-x.png');
  assert.deepEqual(mediaKeys({ id: 'p', media_path: 'file:///m/a%20b.png' }), ['media/p-a b.png', 'media/a b.png']);

  const b = nodeDb();
  await repo.prepare(b);
  const asked: string[] = [];
  const done = await restoreBackup(b, backup, async (t) => {
    asked.push(t.id);
    return 'file:///new/x.png';
  });
  assert.deepEqual(done, { added: 3, skipped: 0, files: 1, ids: ['q', 'p', 'r'] });
  assert.deepEqual(asked, ['p'], 'only notes with a file ask for one');
  const q = (await repo.getThought(b, 'q'))!;
  const before = (await repo.getThought(a, 'q'))!;
  for (const k of ['todo', 'remind_at', 'repeat', 'priority', 'done_at', 'pinned', 'recall_step', 'recall_at', 'list', 'focus_min', 'repeat_until', 'notebook_id', 'created_at'] as const) {
    assert.deepEqual(q[k], before[k], `${k} survives a backup and restore`);
  }
  assert.equal(q.notif_id, null, 'a new alarm is made on the restoring phone, not copied');
  assert.ok((await repo.getThought(b, 'r'))!.trashed_at, 'a trashed note goes back to the trash');
  assert.equal((await repo.getThought(b, 'p'))!.media_path, 'file:///new/x.png');
  assert.deepEqual((await repo.tagsOf(b, 'q')).map((t) => t.name), ['money']);
  assert.equal((await repo.listLinks(b)).length, 1);
  assert.deepEqual((await repo.listNotebooks(b)).map((n) => [n.name, n.color, n.count]), [['Work', 2, 1]], 'notebooks come back with their notes');
  // A backup from before notebooks restores into Inbox.
  const old = { ...backup, notebooks: undefined, thoughts: backup.thoughts.map((t) => ({ ...t, id: `old-${t.id}`, notebook_id: undefined as unknown as null })) };
  const c3 = nodeDb();
  await repo.prepare(c3);
  await restoreBackup(c3, old, async () => null);
  assert.equal((await repo.getThought(c3, 'old-q'))!.notebook_id, null);
  // Restoring twice adds nothing.
  assert.deepEqual(await restoreBackup(b, backup, async () => null), { added: 0, skipped: 3, files: 0, ids: [] });
  // A note that came back without its file (the Google backup snapshot) gets it from a later full backup; one that has its file keeps it.
  const refilled = await restoreBackup(b, backup, async () => 'file:///again/x.png', undefined, (path) => path === 'file:///new/x.png');
  assert.deepEqual(refilled, { added: 0, skipped: 3, files: 1, ids: [] });
  assert.equal((await repo.getThought(b, 'p'))!.media_path, 'file:///again/x.png');
  assert.deepEqual((await restoreBackup(b, backup, async () => 'file:///third.png', undefined, () => false)).files, 0);

  // The Google backup snapshot (#50): portable settings only, and only on a new, empty database.
  assert.deepEqual(pickSettings({ accent: 'blue', focus: '{"id":"q"}', backup_folder: 'content://x', lock: '', note_font: 'serif' }), { accent: 'blue', note_font: 'serif' });
  assert.ok(!(PORTABLE_SETTINGS as readonly string[]).includes('focus'), 'a running focus session belongs to one phone');
  await repo.setMeta(a, 'accent', 'green');
  await repo.setMeta(a, 'backup_folder', 'content://tree/x');
  const settings = await readSettings(a);
  assert.equal(settings.accent, 'green');
  assert.equal('backup_folder' in settings, false);
  const d = nodeDb();
  await repo.prepare(d);
  assert.equal(await applySettings(d, { ...settings, backup_folder: 'content://evil', usage: 'on' }), 2);
  assert.equal(await repo.getMeta(d, 'accent'), 'green');
  assert.equal(await repo.getMeta(d, 'backup_folder'), null, 'only portable keys are put back');
  assert.equal(await applySettings(d, undefined), 0);
  assert.equal(shouldRestore({ newDatabase: true, notes: 0 }), true);
  assert.equal(shouldRestore({ newDatabase: true, notes: 4 }), false, 'never over notes already here');
  assert.equal(shouldRestore({ newDatabase: false, notes: 0 }), false, 'a phone whose notes were all deleted does not get them back');
  assert.equal(snapshotDue({ changed: false, last: 0, now: 1 }), false);
  assert.equal(snapshotDue({ changed: true, last: 0, now: 1 }), true);
  assert.equal(snapshotDue({ changed: true, last: 1000, now: 1000 + SNAPSHOT_EVERY - 1 }), false);
  assert.equal(snapshotDue({ changed: true, last: 1000, now: 1000 + SNAPSHOT_EVERY - 1, force: true }), true);
  // An old phone's snapshot that waits for its key from Block Store is read on a later launch and never written over.
  assert.equal(snapshotDue({ changed: true, last: 0, now: 1, force: true, waiting: true }), false);
  assert.equal(shouldRestore({ newDatabase: false, notes: 3, waiting: true }), true, 'a waiting snapshot is merged in when its key comes');
  assert.equal(restoreOn(null), true, 'on unless switched off');
  assert.equal(restoreOn('off'), false);
  assert.match(restorePointSummary({ on: true, last: 0, bytes: 0, big: false, encrypted: true, now: 5 }), /next time you leave/);
  assert.match(restorePointSummary({ on: true, last: 0, bytes: 0, big: true, encrypted: true, now: 5 }), /over 24 MB/);
  assert.match(restorePointSummary({ on: true, last: 1, bytes: 2_500_000, big: false, encrypted: true, now: 1 + 3 * 3600_000 }), /3 h ago, 2\.4 MB, encrypted/);
  assert.match(restorePointSummary({ on: false, last: 1, bytes: 1, big: false, encrypted: true, now: 2 }), /^Off/);
  assert.equal(restoredMessage(1), 'Restored 1 note from your Google backup');
  assert.equal(restoredMessage(12), 'Restored 12 notes from your Google backup');
}

/** Search with filters, sort and tags, run once with the full-text index and once without it. */
async function searchChecks(): Promise<void> {
  for (const indexed of [true, false]) {
    const db = nodeDb();
    if (!indexed) {
      const run = db.run;
      db.run = (sql, params) => (/VIRTUAL TABLE/i.test(sql) ? Promise.reject(new Error('no fts')) : run(sql, params));
    }
    await repo.prepare(db);
    assert.equal(repo.hasSearchIndex(), indexed);
    const D = 86_400_000;
    const day = (n: number) => 1_700_000_000_000 + n * D;
    await repo.insertThought(db, { id: 'a', kind: 'text', body: 'Dig the garden beds', created_at: day(1) });
    await repo.insertThought(db, { id: 'b', kind: 'text', body: 'Buy seeds for the garden', created_at: day(5) });
    await repo.insertThought(db, { id: 'c', kind: 'text', body: 'Prune the roses', created_at: day(9) });
    await repo.insertThought(db, { id: 'd', kind: 'voice', body: 'Garden plan spoken', created_at: day(12) });
    await repo.insertThought(db, { id: 'e', kind: 'text', body: 'Garden shed roof', created_at: day(15) });
    await repo.addTag(db, 'c', 'garden');
    await repo.addTag(db, 'a', 'Work');
    await repo.addTag(db, 'b', 'work');
    await repo.addTag(db, 'e', '@Meera');
    await repo.setTodo(db, 'a', { remindAt: day(30), notifId: null });
    await repo.setTodo(db, 'b', { remindAt: null, notifId: null });
    await repo.setDone(db, 'b', true);
    await repo.setPinned(db, 'e', true);
    const ids = async (q: string, o: repo.SearchOptions = {}) => (await repo.searchThoughts(db, q, o)).map((t) => t.id).sort();
    const ordered = async (q: string, o: repo.SearchOptions = {}) => (await repo.searchThoughts(db, q, o)).map((t) => t.id);
    const label = indexed ? 'index' : 'no index';

    assert.deepEqual(await ids('garden'), ['a', 'b', 'c', 'd', 'e'], `a note tagged garden is found by the word, ${label}`);
    assert.deepEqual(await ids('garden', { kind: 'voice' }), ['d'], `kind narrows the same results, ${label}`);
    assert.deepEqual(await ids('garden', { tag: 'work' }), ['a', 'b'], `a tag narrows words, whatever its capitals, ${label}`);
    assert.deepEqual(await ids('#GARDEN', { kind: 'text' }).then((x) => x.includes('c')), true, `a leading # still finds the tag, ${label}`);
    assert.deepEqual(await ids('', { tag: 'work' }), ['a', 'b'], `filters alone list notes, ${label}`);
    assert.deepEqual(await ordered('', { tag: 'work' }), ['b', 'a'], `newest first by default with no words, ${label}`);
    assert.deepEqual(await ordered('', { tag: 'work', sort: 'oldest' }), ['a', 'b'], `oldest first, ${label}`);
    assert.deepEqual(await ordered('garden', { sort: 'newest' }), ['e', 'd', 'c', 'b', 'a'], `sort by newest, ${label}`);
    assert.deepEqual(await ordered('garden', { sort: 'oldest' }), ['a', 'b', 'c', 'd', 'e'], `sort by oldest, ${label}`);
    assert.deepEqual(await ids('', { todo: 'open' }), ['a'], `open to-dos, ${label}`);
    assert.deepEqual(await ids('', { todo: 'done' }), ['b'], `done to-dos, ${label}`);
    assert.deepEqual(await ids('', { todo: 'reminder' }), ['a'], `to-dos with a reminder, ${label}`);
    assert.deepEqual(await ids('', { todo: 'pinned' }), ['e'], `pinned, ${label}`);
    assert.deepEqual(await ids('', { from: day(5), to: day(12) }), ['b', 'c'], `from is included, to is not, ${label}`);
    assert.deepEqual(await ids('garden', { from: day(10) }), ['d', 'e'], `a date narrows words, ${label}`);
    assert.deepEqual(await ids('', { todo: 'open', from: day(0), to: day(3) }), ['a'], `open to-dos from a time window with no words, ${label}`);
    assert.deepEqual(await ids('', { limit: 2 }), ['d', 'e'], `a limit keeps the newest, ${label}`);

    // The trash is never searched, by words or by tag.
    await repo.trashThought(db, 'c');
    assert.deepEqual(await ids('garden'), ['a', 'b', 'd', 'e'], `a trashed note is not found by its tag, ${label}`);

    // The tag list: plain tags on live notes, most used first, people left out.
    assert.deepEqual(await repo.tagCounts(db), [{ name: 'Work', n: 2 }], `tag counts skip the trash and @people, ${label}`);
    await repo.addTag(db, 'd', 'workshop');
    await repo.addTag(db, 'd', 'Network');
    assert.deepEqual(await repo.tagSuggestions(db, 'e', 'wor'), ['Work', 'workshop', 'Network'], `typing wor offers work first, then tags that merely contain it, ${label}`);
    assert.deepEqual(await repo.tagSuggestions(db, 'e', 'work'), ['Work', 'workshop', 'Network'], label);
    assert.deepEqual(await repo.tagSuggestions(db, 'e', 'net'), ['Network'], label);
    assert.deepEqual(await repo.tagSuggestions(db, 'a', ''), ['Network', 'workshop'], `with nothing typed, popular tags the note lacks, ${label}`);
    // Notes found by meaning go through the same filters and never include the trash.
    assert.deepEqual((await repo.thoughtsByIds(db, ['a', 'b', 'c', 'zzz'], { tag: 'work' })).map((t) => t.id).sort(), ['a', 'b'], `thoughtsByIds applies filters and skips unknown ids, ${label}`);
    assert.deepEqual((await repo.thoughtsByIds(db, ['a', 'd'], { kind: 'voice' })).map((t) => t.id), ['d'], label);
    assert.deepEqual(await repo.thoughtsByIds(db, []), [], label);

    // Batch helpers act on a list of ids in one pass.
    await repo.setPinnedMany(db, ['a', 'b'], true);
    assert.deepEqual(await ids('', { todo: 'pinned' }), ['a', 'b', 'e'], `pin many, ${label}`);
    await repo.setPinnedMany(db, ['a', 'b'], false);
    await repo.addTagMany(db, ['d', 'e'], 'Batch');
    assert.deepEqual(await ids('', { tag: 'batch' }), ['d', 'e'], `tag many, ${label}`);
    assert.equal(await repo.addTodoMany(db, ['c', 'd', 'e']), 2, `to-do many skips a trashed note, ${label}`);
    assert.equal(await repo.addTodoMany(db, ['c', 'd', 'e']), 0, `already on the list are left alone, ${label}`);
  }
  // Put the index back for the checks that follow.
  await repo.prepare(nodeDb());
}

async function usageChecks(): Promise<void> {
  const db = nodeDb();
  await repo.prepare(db);
  // Counts add up per day and metric, and a day is deleted on its own.
  await repo.addUsage(db, '2026-11-16', 10);
  await repo.addUsage(db, '2026-11-16', 10, 2);
  await repo.addUsage(db, '2026-11-17', 1);
  assert.deepEqual(await repo.usageDays(db), ['2026-11-16', '2026-11-17']);
  assert.deepEqual(await repo.usageFor(db, '2026-11-16'), [{ metric: 10, uses: 3 }]);
  await repo.clearUsage(db, '2026-11-16');
  assert.deepEqual(await repo.usageDays(db), ['2026-11-17']);
  await repo.clearUsage(db);
  assert.deepEqual(await repo.usageDays(db), [], 'saying no deletes everything waiting');

  // Only finished days are sent, at most a week of them; older ones are dropped.
  const days = ['2026-11-01', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-17'];
  assert.deepEqual(plan(days, '2026-11-17'), { send: days.slice(1, 8), drop: ['2026-11-01'] });
  assert.deepEqual(plan(['2026-11-17'], '2026-11-17'), { send: [], drop: [] }, 'today waits until it is over');

  // The message carries known actions only, capped, and nothing else.
  const m = buildMessage('2026-11-16', '0.8.0', [{ metric: 10, uses: 4 }, { metric: 11, uses: 9000 }, { metric: 999, uses: 2 }, { metric: 50, uses: 1 }, { metric: 21, uses: 0 }], [53, 50, 53], [71, 81, 91]);
  assert.deepEqual(m, { day: '2026-11-16', v: '0.8.0', a: { '10': 4, '11': CAP }, s: [50, 53], b: [71, 81, 91] });
  assert.deepEqual(Object.keys(m).sort(), ['a', 'b', 's', 'v', 'day'].sort(), 'no id, no time, no content');
  assert.ok(describe(m).includes('Typed a quick thought: 4'));

  // The rough ranges.
  assert.deepEqual([1, 2, 3, 4, 6, 7].map(activeBucket), [70, 71, 71, 72, 72, 73]);
  const D = 86_400_000;
  assert.deepEqual([0, 7, 28, 91].map((d) => ageBucket(0, d * D)), [80, 81, 82, 83]);
  assert.deepEqual([0, 9, 10, 99, 100, 1000].map(notesBucket), [90, 90, 91, 91, 92, 93]);
  const seen = rememberDay(rememberDay(['2026-11-10'], '2026-11-16'), '2026-11-16');
  assert.deepEqual(seen, ['2026-11-16', '2026-11-10']);
  assert.equal(daysActiveIn(['2026-11-16', '2026-11-10', '2026-11-09'], '2026-11-16'), 2, 'only the 7 days ending that day count');
  assert.match(localDay(Date.now()), /^\d{4}-\d{2}-\d{2}$/);
}

async function notebookChecks(): Promise<void> {
  const d = nodeDb();
  await repo.prepare(d);
  for (const id of ['a', 'b', 'c']) await repo.insertThought(d, { id, kind: 'text', title: id, body: '', created_at: 1 });
  const work = await repo.createNotebook(d, '  Work ', 0);
  const trip = await repo.createNotebook(d, 'Trip to Goa', 3);
  assert.equal(work.name, 'Work');
  assert.deepEqual((await repo.listNotebooks(d)).map((n) => n.name), ['Work', 'Trip to Goa']);
  await repo.setNotebook(d, ['a', 'b'], work.id);
  await repo.setNotebook(d, ['c'], trip.id);
  await repo.trashThought(d, 'b');
  assert.deepEqual((await repo.listNotebooks(d)).map((n) => n.count), [1, 1], 'counts leave out the trash');
  const before = (await repo.getThought(d, 'a'))!.updated_at;
  await repo.setNotebook(d, ['a'], trip.id);
  assert.equal((await repo.getThought(d, 'a'))!.updated_at, before, 'moving a note is not editing it');
  assert.equal(await repo.outboxCount(d), 0, "notebooks are not sent to the cloud");
  await repo.moveNotebook(d, trip.id, -1);
  assert.deepEqual((await repo.listNotebooks(d)).map((n) => n.name), ['Trip to Goa', 'Work']);
  await repo.updateNotebook(d, work.id, { name: 'Office', color: 5, archived: true });
  assert.deepEqual((await repo.listNotebooks(d)).map((n) => n.name), ['Trip to Goa'], 'archived notebooks are hidden');
  assert.equal((await repo.listNotebooks(d, { archived: true })).find((n) => n.id === work.id)?.name, 'Office');
  const gone = (await repo.deleteNotebook(d, trip.id))!;
  assert.deepEqual(gone.ids.sort(), ['a', 'c']);
  assert.equal((await repo.getThought(d, 'a'))!.notebook_id, null, 'deleting a notebook moves its notes to Inbox');
  await repo.restoreNotebook(d, gone.notebook, gone.ids);
  assert.equal((await repo.getThought(d, 'c'))!.notebook_id, trip.id, 'Undo puts them back');
  assert.equal((await repo.listNotebooks(d))[0].count, 2);
}

function nudgeChecks(): void {
  assert.deepEqual([18, 18.5, 19].map(timeLabel), ['6 pm', '6:30 pm', '7 pm']);
  assert.ok(EVENINGS.includes(18) && EVENINGS.includes(18.5));
  const afternoon = new Date(2026, 11, 6, 15, 0).getTime();
  const first = new Date(nextAt(18.5, afternoon));
  assert.deepEqual([first.getDate(), first.getHours(), first.getMinutes()], [6, 18, 30]);
  const late = new Date(2026, 11, 6, 21, 0).getTime();
  assert.equal(new Date(nextAt(18.5, late)).getDate(), 7);
  const week = nextEvenings(18.5, afternoon);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((t) => new Date(t).getDate()), [6, 7, 8, 9, 10, 11, 12]);
  assert.ok(week.every((t) => new Date(t).getHours() === 18 && new Date(t).getMinutes() === 30));
  assert.equal(new Set(week.map((t) => eveningNudge(0, t).body)).size, IDEA_PROMPTS.length, 'prompts turn over by day');
  assert.equal(eveningNudge(0, week[0]).open, '/compose');
  const saved = eveningNudge(2, week[0]);
  assert.equal(saved.open, '/');
  assert.match(saved.body, /You saved 2 things today/);
}

function themeChecks(): void {
  // The recipe reproduces DESIGN.md's light group colours closely.
  assert.equal(oklchToHex(0.93, 0.04, 75).slice(0, 3), '#F8');
  const ids = new Set<string>();
  for (const t of THEMES) {
    assert.ok(!ids.has(t.id), `theme ${t.id} listed twice`);
    ids.add(t.id);
    const p = t.palette;
    assert.ok(contrast(p.ink, p.bg) >= 7, `${t.id}: ink on bg ${contrast(p.ink, p.bg).toFixed(1)}`);
    assert.ok(contrast(p.ink, p.surface) >= 7, `${t.id}: ink on surface`);
    assert.ok(contrast(p.soft, p.bg) >= 4.5, `${t.id}: soft on bg ${contrast(p.soft, p.bg).toFixed(1)}`);
    assert.ok(contrast(p.danger, p.bg) >= 4.5, `${t.id}: danger on bg`);
    assert.ok(contrast(p.onInk, p.ink) >= 7, `${t.id}: onInk on ink`);
    assert.equal(p.groupFill.length, 8);
    for (let i = 0; i < 8; i++) assert.ok(contrast(p.groupText, p.groupFill[i]) >= 4.5, `${t.id}: group text on fill ${i}`);
    for (const a of ACCENT_NAMES) {
      const q = paletteFor(t, a);
      assert.ok(contrast(q.accent, q.bg) >= 4.5, `${t.id}/${a}: accent on bg ${contrast(q.accent, q.bg).toFixed(1)}`);
      assert.ok(contrast(q.onAccent, q.accent) >= 4.5, `${t.id}/${a}: text on accent`);
    }
  }
  assert.equal(parseAppearance('sepia'), 'sepia');
  assert.equal(parseAppearance('nope'), 'system');
  assert.equal(parseNightTheme('light'), 'black');
  assert.equal(parseNightTheme('midnight'), 'midnight');
  assert.equal(resolveTheme('system', true, 'midnight').id, 'midnight');
  assert.equal(resolveTheme('system', false, 'midnight').id, 'light');
  assert.equal(resolveTheme('black', false).id, 'black');
}

function todayChecks(): void {
  const day = 86_400_000;
  const now = new Date(2026, 11, 6, 12).getTime();
  const a = { id: 'a', created_at: now - 3 * day, updated_at: now - 60_000 }; // old note, edited a minute ago
  const b = { id: 'b', created_at: now - 3_600_000, updated_at: now - 3_600_000 }; // made an hour ago
  const c = { id: 'c', created_at: now - day, updated_at: 0 }; // never edited
  const newest = [b, c, a];
  assert.equal(parseTodayOrder('edited'), 'edited');
  assert.equal(parseTodayOrder(null), 'newest');
  assert.equal(touchedAt(c), c.created_at);
  assert.equal(inTodayOrder(newest, 'newest'), newest);
  assert.deepEqual(inTodayOrder(newest, 'edited').map((t) => t.id), ['a', 'b', 'c']);
  assert.equal(latestNote(newest, 'newest')?.id, 'b');
  assert.equal(latestNote(newest, 'edited')?.id, 'a');
  assert.equal(latestNote([], 'edited'), null);
  assert.deepEqual(daySections(newest, 'newest', now).map((s) => [s.title, s.data.map((t) => t.id).join('')]), [['Today', 'b'], ['Yesterday', 'c'], [daySections([a], 'newest', now)[0].title, 'a']]);
  assert.deepEqual(daySections(newest, 'edited', now).map((s) => [s.title, s.data.map((t) => t.id).join('')]), [['Today', 'ab'], ['Yesterday', 'c']]);
}

function shareInChecks(): void {
  assert.equal(shareFailureReason('java.lang.SecurityException: Permission Denial: opening provider'), 'The other app did not allow Engram to read the file.');
  assert.equal(shareFailureReason('ENOSPC: no space left on device'), 'Your phone is out of space, so the file could not be copied.');
  assert.equal(shareFailureReason('java.io.FileNotFoundException: No such file'), 'The file was gone before Engram could copy it.');
  assert.equal(shareFailureReason('something odd'), 'The file could not be copied into Engram.');
  assert.equal(sharedFileWord('image'), 'picture');
  assert.equal(sharedFileWord('file'), 'file');
  assert.deepEqual(copySources('file:///cache/a.jpg', 'content://ig/a'), ['file:///cache/a.jpg', 'content://ig/a']);
  assert.deepEqual(copySources(null, 'content://ig/a'), ['content://ig/a']);
  assert.deepEqual(copySources('content://ig/a', 'content://ig/a'), ['content://ig/a']);
}

async function backlinkChecks(): Promise<void> {
  const ctx = contextAround('We met on Monday. Talked about [[Coogee walk]] and the tide. Then lunch.', 'Coogee walk');
  assert.deepEqual(ctx, { before: 'Talked about ', match: 'Coogee walk', after: ' and the tide.' });
  assert.deepEqual(contextAround('Plan the coogee walk soon', 'Coogee walk'), { before: 'Plan the ', match: 'coogee walk', after: ' soon' });
  assert.equal(contextAround('Nothing here', 'Coogee walk'), null);
  const long = contextAround(`${'a '.repeat(100)}Coogee walk${' b'.repeat(100)}`, 'Coogee walk', 60);
  assert.ok(long && long.before.startsWith('…') && long.after.endsWith('…'));
  assert.ok(linksTo('see [[coogee walk|the walk]]', 'Coogee walk'));
  assert.ok(!linksTo('see coogee walk', 'Coogee walk'));
  assert.equal(firstPlainMention('[[Trips]] and Trips', 'Trips'), 14);
  assert.equal(firstPlainMention('Tripsy', 'Trips'), -1);
  const notes = [
    { id: 'self', title: 'Trips', body: 'Trips' },
    { id: 'a', title: null, body: 'Booked for the trips list' },
    { id: 'b', title: null, body: 'See [[Trips]]' },
    { id: 'c', title: null, body: 'Tripster app' },
  ];
  assert.deepEqual(plainMentions(notes, 'Trips', 'self').map((n) => n.id), ['a']);
  assert.deepEqual(plainMentions(notes, 'Ann', 'self'), []);
  assert.deepEqual(linkFirstMention('Plan trips. More trips.', '<p>Plan <b>trips</b>. More trips.</p>', 'Trips'), {
    text: 'Plan [[trips]]. More trips.',
    html: '<p>Plan <b>[[trips]]</b>. More trips.</p>',
  });
  assert.deepEqual(linkFirstMention('no mention', null, 'Trips'), null);
  const db = nodeDb();
  await repo.prepare(db);
  await repo.insertThought(db, { kind: 'text', title: 'Trips', body: 'x' });
  await repo.insertThought(db, { kind: 'text', title: null, body: 'about trips again' });
  await repo.insertThought(db, { kind: 'text', title: null, body: 'nothing' });
  assert.equal((await repo.mentionsOf(db, 'Trips')).length, 1);
}

async function editorChecks(): Promise<void> {
  // [[ link picker
  assert.deepEqual(linkTrigger('see [[Coo', 9), { start: 4, query: 'Coo' });
  assert.deepEqual(linkTrigger('[[', 2), { start: 0, query: '' });
  assert.equal(linkTrigger('see [[Coo]] ok', 14), null);
  assert.equal(linkTrigger('see [[Coo\nnext', 14), null);
  assert.equal(linkTrigger(`[[${'x'.repeat(61)}`, 63), null);
  assert.equal(linkTrigger('see [x', 6), null);
  const notes = [
    { id: 'self', title: 'Coogee', body: '', created_at: 9 },
    { id: 'a', title: 'Coogee walk', body: '', created_at: 1 },
    { id: 'b', title: 'Walk to Coogee', body: '', created_at: 2 },
    { id: 'c', title: 'coogee', body: '', created_at: 0 },
    { id: 'd', title: 'Beach', body: 'swim at coogee', created_at: 5 },
    { id: 'e', title: 'Coogee pool', body: '', created_at: 3, trashed_at: 4 },
    { id: 'f', title: 'Other', body: 'nothing', created_at: 7 },
  ];
  assert.deepEqual(rankLinks(notes, 'Coogee', 'self').map((n) => n.id), ['c', 'a', 'b', 'd']);
  assert.equal(rankLinks(notes, '', 'self').length, 5);
  assert.deepEqual(rankLinks(notes, 'zz', 'self'), []);
  assert.equal(newNoteTitle('  New   idea '), 'New idea');
  assert.equal(newNoteTitle(' '), null);
  assert.deepEqual(boldRuns('Walk to Coogee', 'coo'), [{ text: 'Walk to ', hit: false }, { text: 'Coo', hit: true }, { text: 'gee', hit: false }]);
  // / menu
  assert.deepEqual(slashTrigger('Hello\n/', 7), { start: 6, end: 7, filter: '' });
  assert.deepEqual(slashTrigger('Hello\n/tab', 10), { start: 6, end: 10, filter: 'tab' });
  assert.equal(slashTrigger('Hello /tab', 10), null, 'only at the start of a line');
  assert.equal(slashTrigger('/tab le', 7), null, 'a space closes it');
  assert.equal(slashTrigger('/tab\nmore', 2), null, 'caret must be at the end of the word');
  assert.deepEqual(matchSlash('tab').map((i) => i.kind), ['table']);
  assert.deepEqual(matchSlash('pic').map((i) => i.kind), ['picture']);
  assert.equal(matchSlash('').length, 8);
  assert.equal(matchSlash('zzz').length, 0);
  assert.equal(occurrencesBefore('/h a /h b /h', '/h', 10), 2);
  assert.equal(replaceSlashInHtml('<html><p>Hi</p><p>/head</p></html>', '/head', 0), '<html><p>Hi</p><br></html>');
  assert.equal(replaceSlashInHtml('<html><p>/x</p><p>/x</p></html>', '/x', 1), '<html><p>/x</p><br></html>');
  assert.equal(replaceSlashInHtml('<html><p>/t</p></html>', '/t', 0, '<h2>A</h2>'), '<html><h2>A</h2></html>');
  assert.equal(replaceSlashInHtml('<html><p>/nope</p></html>', '/x', 0), null);
  assert.equal(templateBody('<html><h2>A</h2></html>'), '<h2>A</h2>');
  // The menu leaves the note room on a phone with the keyboard up (891 dp window, 390 dp keyboard).
  assert.equal(menuListHeight(891, 390, 360), 141);
  assert.equal(menuListHeight(2000, 300, 360), 280, 'never taller than the most');
  assert.equal(menuListHeight(600, 400, 360), 56, 'always at least one row');
  assert.equal(menuListHeight(1000, 0, 360), 190, 'an unknown keyboard counts as 45% of the window');
  // tables
  const t0 = newTable(2, 2);
  let ts = setCell([t0], t0.id, 0, 0, 'Item');
  ts = setCell(ts, t0.id, 1, 0, 'Milk');
  ts = setCell(ts, t0.id, 1, 1, '2 | litres');
  assert.equal(tablesToText(ts), 'Item | \nMilk | 2 | litres');
  ts = addRow(ts, t0.id);
  assert.equal(ts[0].rows.length, 3);
  ts = addColumn(ts, t0.id, 0);
  assert.deepEqual(ts[0].rows[1], ['Milk', '', '2 | litres']);
  ts = deleteColumn(ts, t0.id, 1);
  ts = deleteRow(ts, t0.id, 2);
  assert.deepEqual(ts[0].rows, [['Item', ''], ['Milk', '2 | litres']]);
  assert.deepEqual(parseTables(stringifyTables(ts)), ts);
  assert.deepEqual(parseTables('nonsense'), []);
  assert.deepEqual(parseTables('[{"id":"x","rows":[["a"],["b","c"]]}]'), [{ id: 'x', rows: [['a', ''], ['b', 'c']] }]);
  assert.equal(stringifyTables([]), null);
  assert.equal(deleteRow([{ id: 'z', rows: [['a']] }], 'z', 0).length, 0, 'the last row takes the table with it');
  const md = tableToMarkdown(ts[0]);
  assert.equal(md, '| Item |  |\n| --- | --- |\n| Milk | 2 \\| litres |');
  const back = extractMarkdownTables(`Intro\n\n${md}\n\nAfter`);
  assert.equal(back.rest, 'Intro\n\nAfter');
  assert.deepEqual(back.tables[0].rows, ts[0].rows);
  assert.deepEqual(parseCsv('Name,Qty\n"Eggs, large",12\n"Say ""hi""",\n'), [['Name', 'Qty'], ['Eggs, large', '12'], ['Say "hi"', '']]);
  // Markdown export and import carry tables.
  const out = noteToMarkdown({ title: 'Shop', body: 'list', body_html: null, url: null, created_at: 0, tags: [], links: [], tables: stringifyTables(ts) });
  assert.ok(out.includes('| Milk | 2 \\| litres |'));
  const imported = parseTextFile('Shop.md', out);
  assert.deepEqual(imported?.tables?.[0].rows, ts[0].rows);
  assert.ok(!imported?.body.includes('| Milk'));
  // Table words are searchable, and a backup carries the column.
  const db = nodeDb();
  await repo.prepare(db);
  await repo.insertThought(db, { id: 'tb', kind: 'text', title: 'Groceries', body: 'for the week', tables: stringifyTables(ts) });
  assert.deepEqual((await repo.searchThoughts(db, 'litres')).map((t) => t.id), ['tb']);
  const bk = await makeBackup(db);
  const db2 = nodeDb();
  await repo.prepare(db2);
  await restoreBackup(db2, parseBackup(JSON.stringify(bk)), async () => null);
  assert.deepEqual(parseTables((await repo.getThought(db2, 'tb'))!.tables), ts);
  // pictures in a body
  const html = '<html><p>a</p><img src="file:///data/files/media/x%201.jpg" width="320" height="240"/><img src="https://e.com/y.png"/><img src="file:///data/files/media/x%201.jpg"/></html>';
  assert.deepEqual(bodyPictures(html), ['file:///data/files/media/x%201.jpg', 'https://e.com/y.png']);
  assert.deepEqual(ownPictures(html), ['file:///data/files/media/x%201.jpg']);
  assert.equal(bodyPictureKey('file:///data/files/media/x%201.jpg'), 'media/body/x 1.jpg');
  assert.ok(movePictures(html, new Map([['file:///data/files/media/x%201.jpg', 'file:///new/media/x.jpg']])).includes('src="file:///new/media/x.jpg" width'));
  // The editor is shown Engram's own pictures through the provider, and the note keeps the file's address (#65).
  const shownPics = showPictures(html, (src) => src.replace('file:///data/files/media/', 'content://dev.pavitra.engram.media/'));
  assert.equal(bodyPictures(shownPics.html).filter((s) => s.startsWith('content://')).length, 1);
  assert.ok(shownPics.html.includes('src="https://e.com/y.png"'));
  assert.equal(movePictures(shownPics.html, shownPics.back), html);
  assert.equal(showPictures(html, (src) => src).html, html);
  assert.equal(showPictures(html, (src) => src).back.size, 0);
  assert.deepEqual(fitPicture(1000, 500), { width: 320, height: 160 });
  assert.deepEqual(fitPicture(100, 50), { width: 100, height: 50 });
  await repo.insertThought(db, { id: 'pic', kind: 'text', title: null, body: 'x', body_html: html });
  const restored = nodeDb();
  await repo.prepare(restored);
  await restoreBackup(restored, parseBackup(JSON.stringify(await makeBackup(db))), async () => null, async (src) => (src.includes('x%201') ? 'file:///here/media/x 1.jpg' : null));
  assert.equal(bodyPictures((await repo.getThought(restored, 'pic'))!.body_html)[0], 'file:///here/media/x 1.jpg');
  assert.ok(await repo.pictureUsedElsewhere(db, 'file:///data/files/media/x%201.jpg', 'other'));
  assert.ok(!(await repo.pictureUsedElsewhere(db, 'file:///data/files/media/x%201.jpg', 'pic')));
  await repo.appendImageText(db, 'pic', 'first words');
  await repo.appendImageText(db, 'pic', 'more words');
  assert.equal((await repo.getThought(db, 'pic'))!.seen_text, 'first words\n\nmore words');
}

async function dailyChecks(): Promise<void> {
  assert.equal(dailyTitle('2026-12-12'), 'Saturday 12 December');
  assert.equal(dailyHeading('2026-12-12', dayStart('2026-06-01')), 'Saturday, 12 December');
  assert.equal(dailyHeading('2025-12-12', dayStart('2026-06-01')), 'Friday, 12 December 2025');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(dayOf(dayStart('2026-12-12') + 5 * 3600_000), '2026-12-12');
  assert.ok(isDay('2026-12-12'));
  assert.ok(!isDay('2026-02-30') && !isDay('12-12-2026') && !isDay(undefined));
  assert.equal(dailyKey('2026-12-12'), 'daily:2026-12-12');
  const yesterday = '<html><h2>Top three</h2><ul data-type="checkbox"><li checked>Ship it</li><li>Call Mum</li><li>Fix &lt;tap&gt;</li><li></li></ul></html>';
  assert.deepEqual(unticked(yesterday), ['Call Mum', 'Fix <tap>']);
  const tpl = '<html><h2>Top three</h2><ul data-type="checkbox"><li></li></ul><h2>Notes</h2><p></p></html>';
  const made = dailyHtml(tpl, ['Call Mum', 'Fix <tap>', 'Call Mum']);
  assert.equal(made, `<html><h2>${CARRIED_HEADING}</h2><ul data-type="checkbox"><li>Call Mum</li><li>Fix &lt;tap&gt;</li></ul><h2>Top three</h2><ul data-type="checkbox"><li></li></ul><h2>Notes</h2><p></p></html>`);
  assert.equal(dailyHtml(tpl, []), tpl);
  assert.equal(htmlText(made), `${CARRIED_HEADING}\nCall Mum\nFix <tap>\nTop three\nNotes`);
  const db = nodeDb();
  await repo.prepare(db);
  const a = await repo.insertThought(db, { kind: 'text', title: 'Friday', body: 'x', created_at: dayStart('2026-12-11') + 3600_000 });
  const b = await repo.insertThought(db, { kind: 'text', title: 'Thursday', body: 'x', created_at: dayStart('2026-12-10') + 3600_000 });
  await repo.setMeta(db, dailyKey('2026-12-10'), b.id);
  await repo.setMeta(db, dailyKey('2026-12-11'), a.id);
  assert.equal((await repo.dailyNoteBefore(db, dailyKey('2026-12-12')))!.id, a.id);
  await repo.trashThought(db, a.id);
  assert.equal(await repo.dailyNote(db, dailyKey('2026-12-11')), null);
  assert.equal((await repo.dailyNoteBefore(db, dailyKey('2026-12-12')))!.id, b.id);
  const between = await repo.madeBetween(db, dayStart('2026-12-10'), dayStart('2026-12-11'));
  assert.deepEqual(between.map((t) => t.id), [b.id]);
}

async function cryptoChecks(): Promise<void> {
  // What happens to the database file before PowerSync opens it.
  assert.equal(databasePlan('', true), 'fresh');
  assert.equal(databasePlan(SQLITE_HEADER, true), 'encrypt');
  assert.equal(databasePlan(SQLITE_HEADER, false), 'plain');
  assert.equal(databasePlan('\u0093\u0012random bytes...', true), 'encrypted');
  assert.deepEqual(
    tablesToCompare([
      { name: 'ps_data__thoughts', rootpage: 4 },
      { name: 'thoughts_fts', rootpage: 0 },
      { name: 'thoughts_fts_data', rootpage: 9 },
      { name: 'sqlite_sequence', rootpage: 3 },
    ]),
    ['ps_data__thoughts', 'thoughts_fts_data'],
  );
  assert.equal(sameCounts({ a: 2, b: 0 }, { a: 2, b: 0, c: 1 }), true);
  assert.equal(sameCounts({ a: 2 }, { a: 1 }), false);
  assert.equal(sameCounts({ a: 2 }, {}), false);
  assert.equal(sameCounts({}, {}), false, 'an empty count means the copy was not checked');
  assert.equal(wrongKey('file is not a database'), true);
  assert.equal(wrongKey('database is locked'), false);
  // Only Engram's own media files are read through the provider.
  const dir = 'file:///data/user/0/dev.pavitra.engram/files/media/';
  assert.equal(mediaNameOf(`${dir}abc.jpg`, dir), 'abc.jpg');
  assert.equal(mediaNameOf('/data/user/0/dev.pavitra.engram/files/media/abc.jpg', dir.slice(0, -1)), 'abc.jpg');
  assert.equal(mediaNameOf(`${dir}sub/abc.jpg`, dir), null);
  assert.equal(mediaNameOf('file:///data/user/0/dev.pavitra.engram/cache/abc.jpg', dir), null);
  assert.equal(mediaNameOf('content://media/external/images/1', dir), null);
  assert.equal(mediaNameOf(null, dir), null);
  // Names are never trusted: a stray % doesn't throw, and an escaped / or .. points nowhere.
  assert.equal(mediaNameOf(`${dir}100%25%20done.jpg`, dir), '100% done.jpg');
  assert.equal(mediaNameOf(`${dir}50%off.jpg`, dir), '50%off.jpg');
  assert.equal(mediaNameOf(`${dir}..%2Fdatabases%2Fengram.db`, dir), null);
  assert.equal(mediaNameOf(`${dir}%2E%2E`, dir), null);
  assert.equal(decodeSafely('a%zz'), 'a%zz');
  assert.equal(isPlainName('a.jpg'), true);
  assert.equal(isPlainName('../a.jpg'), false);
  assert.equal(safeFileName('photo%20one.jpg'), 'photo one.jpg');
  assert.equal(safeFileName('..%2F..%2Fshared_prefs%2Fkeys.xml'), '___.._shared_prefs_keys.xml');
  assert.equal(safeFileName('..'), 'file');
  assert.equal(safeFileName('%2F'), 'file');
  assert.equal(safeFileName(''), 'file');
  assert.equal(safeFileName('a\\b.jpg'), 'a_b.jpg');
  assert.equal(mediaName('file:///data/x/files/media/..%2F..%2Fdatabases%2Fengram.db').includes('/'), false);
  assert.equal(pictureName('file:///data/x/files/media/%2E%2E%2Fevil.png?x=1'), '___evil.png');
  assert.equal(pictureName('file:///data/x/files/media/bad%zz.png'), 'bad%zz.png');
  // A new key is made only when nothing is encrypted yet and no old phone's snapshot waits for the old key.
  assert.equal(mayMakeKey('fresh', { snapshotWaiting: false, waited: 0 }), true);
  assert.equal(mayMakeKey('fresh', { snapshotWaiting: true, waited: 0 }), false);
  assert.equal(mayMakeKey('encrypt', { snapshotWaiting: true, waited: KEY_WAIT_LAUNCHES - 1 }), false);
  assert.equal(mayMakeKey('fresh', { snapshotWaiting: true, waited: KEY_WAIT_LAUNCHES }), true, 'gives up waiting after a few launches');
  assert.equal(mayMakeKey('encrypted', { snapshotWaiting: false, waited: 0 }), false);
  // An encrypted database with no key here waits for Block Store as long as a snapshot does (#64).
  assert.equal(mayMakeKey('encrypted', { snapshotWaiting: false, waited: KEY_WAIT_LAUNCHES - 1 }), false);
  assert.equal(mayMakeKey('encrypted', { snapshotWaiting: false, waited: KEY_WAIT_LAUNCHES }), true);
  assert.equal(keyNotThereYet('java.lang.IllegalStateException: Block Store has no key for this phone yet'), true);
  assert.equal(keyNotThereYet('Block Store is not reachable and this phone has no key yet'), false, "can't be reached is not the same as empty");
  // Failed tries to encrypt the database count only on the version they were made on (#66).
  assert.deepEqual(parseTries(null, '0.16.0'), { count: 0, version: '0.16.0', error: '' });
  assert.equal(parseTries('3', '0.16.0').count, 0, 'the old bare count starts afresh after the update');
  const tries = formatTries({ count: 2, version: '0.16.0', error: 'the encrypted copy is missing rows' });
  assert.deepEqual(parseTries(tries, '0.16.0'), { count: 2, version: '0.16.0', error: 'the encrypted copy is missing rows' });
  assert.equal(parseTries(tries, '0.16.1').count, 0, 'a new version tries again');
  assert.equal(parseTries('{not json', '0.16.0').count, 0);
  assert.equal(ENCRYPT_TRIES, 3);
  // Settings tells the truth about where the database stands (#66) and about pictures inside notes (#65).
  assert.equal(databaseState({ available: false, key: false, gaveUp: false, noKey: false }), 'unavailable');
  assert.equal(databaseState({ available: true, key: true, gaveUp: false, noKey: false }), 'encrypted');
  assert.equal(databaseState({ available: true, key: false, gaveUp: true, noKey: false }), 'gaveUp');
  assert.equal(databaseState({ available: true, key: false, gaveUp: false, noKey: true }), 'waiting');
  assert.equal(databaseState({ available: true, key: false, gaveUp: false, noKey: false }), 'pending');
  assert.ok(!/next time/i.test(encryptionSummary('gaveUp')), 'never promises a try it will not make');
  assert.ok(/couldn't encrypt/i.test(encryptionSummary('gaveUp')));
  assert.ok(/next time Engram starts/.test(encryptionSummary('pending')));
  assert.ok(/waiting/.test(encryptionSummary('waiting')));
  assert.ok(!/pictures|recordings|files/.test(encryptionSummary('encrypted')), 'what is said of pictures and files comes from counting them');
  // The line under "Leave Engram?" (#61): short, calm, and personal only when it's true.
  assert.ok(EXIT_LINES.length >= 4);
  for (const line of [...EXIT_LINES, savedTodayLine(1)!, savedTodayLine(12)!]) {
    assert.ok(line.length <= 80, `under 80 characters: ${line}`);
    assert.ok(!line.includes('!'), `no exclamation marks: ${line}`);
    assert.ok(!/are you sure|streak|don't lose|miss out/i.test(line), `no guilt or streak pressure: ${line}`);
  }
  assert.equal(savedTodayLine(0), null);
  assert.equal(savedTodayLine(1), 'You saved 1 thought today. It’s safe here.');
  assert.equal(savedTodayLine(3), 'You saved 3 thoughts today. They’re safe here.');
  assert.equal(exitLine(0, 0), EXIT_LINES[0]);
  assert.equal(exitLine(0, 0.999), EXIT_LINES[EXIT_LINES.length - 1]);
  assert.equal(exitLine(2, 0.999), savedTodayLine(2), 'the personal line is one of the choices on a day with notes');
  assert.ok(!Array.from({ length: 50 }, (_, i) => exitLine(0, i / 50)).some((l) => l.startsWith('You saved')), 'never claims a save that did not happen');
  const noon = new Date(2026, 11, 12, 12).getTime();
  assert.equal(savedToday([noon - 3_600_000, noon - 13 * 3_600_000, noon], noon), 2, 'only notes since midnight');
  // Plain sizes from encrypted sizes, as Tink lays them out (measured with Tink 1.24).
  for (const [plain, sealed] of [[0, 60], [1, 61], [4040, 4100], [4041, 4117], [8121, 8213], [1_000_003, 1_003_983]]) {
    assert.equal(plainSizeFromSealed(sealed), plain, `plain size of ${sealed}`);
  }
  assert.equal(sealProgress(3, 3), 'All your pictures, recordings and files are encrypted too.');
  assert.equal(sealProgress(1, 4), 'Encrypting pictures, recordings and files: 1 of 4.');
  assert.match(unreadableFolder(Date.UTC(2026, 11, 12, 10, 5, 7)), /^unreadable\/2026-12-12-10-05-07$/);

  // Every file of a note's own is found to encrypt, the pictures inside its text and inside its earlier versions too (#65).
  const db = nodeDb();
  await repo.prepare(db);
  await repo.insertThought(db, { kind: 'image', body: '', media_path: `${dir}own.jpg` });
  await repo.insertThought(db, { kind: 'image', body: '', media_path: `${dir}shared.jpg` });
  await repo.insertThought(db, { kind: 'text', body: 'x', body_html: `<p>x</p><img src="${dir}shared.jpg" width="10" height="10">` });
  const edited = await repo.insertThought(db, { kind: 'text', body: 'y', body_html: `<p>y</p><img src="${dir}earlier.jpg"><img src="https://example.com/media/web.jpg">` });
  await repo.updateThought(db, edited.id, { title: null, body: 'y', body_html: '<p>y</p>' });
  assert.deepEqual((await repo.mediaPaths(db)).sort(), [`${dir}own.jpg`, `${dir}shared.jpg`]);
  assert.deepEqual(filesToEncrypt(await repo.mediaPaths(db), await repo.bodiesWithPictures(db), dir).sort(), [`${dir}earlier.jpg`, `${dir}own.jpg`, `${dir}shared.jpg`], 'each once, and nothing from outside the folder');
}

async function historyChecks(): Promise<void> {
  assert.deepEqual(tokens('a  b\nc'), ['a', '  ', 'b', '\n', 'c']);
  const d = wordDiff('the quick brown fox', 'the slow brown fox jumps');
  assert.deepEqual(d, [
    { text: 'the ', kind: 'same' },
    { text: 'quick', kind: 'removed' },
    { text: 'slow', kind: 'added' },
    { text: ' brown fox', kind: 'same' },
    { text: ' jumps', kind: 'added' },
  ]);
  assert.equal(d.filter((p) => p.kind !== 'added').map((p) => p.text).join(''), 'the quick brown fox');
  assert.equal(d.filter((p) => p.kind !== 'removed').map((p) => p.text).join(''), 'the slow brown fox jumps');
  assert.equal(changeSummary(d), '2 words added, 1 removed');
  assert.equal(changeSummary(wordDiff('a', 'a b')), '1 word added');
  assert.equal(changeSummary(wordDiff('same', 'same')), 'No change to the words');
  assert.equal(versionText({ title: 'T', body: 'b' }), 'T\nb');
  const DAY = 86_400_000;
  const now = new Date(2026, 11, 12, 12).getTime();
  const recent = [{ id: 'r1', at: now - 1000 }, { id: 'r2', at: now - 2000 }];
  const oldDay = new Date(2026, 5, 1, 9).getTime();
  const old = [{ id: 'o1', at: oldDay }, { id: 'o2', at: oldDay + 3600_000 }, { id: 'o3', at: oldDay - DAY }];
  assert.deepEqual(thinVersions([...recent, ...old], now), ['o1']);
  const many = Array.from({ length: MAX_VERSIONS + 5 }, (_, i) => ({ id: `m${i}`, at: now - i * 60_000 }));
  assert.deepEqual(thinVersions(many, now).sort(), ['m200', 'm201', 'm202', 'm203', 'm204'].sort());

  const db = nodeDb();
  await repo.prepare(db);
  const t = await repo.insertThought(db, { kind: 'text', title: 'Plan', body: 'first' });
  await repo.updateThought(db, t.id, { title: 'Plan', body: 'first', body_html: null });
  assert.equal((await repo.versionsOf(db, t.id)).length, 0, 'no change, no version');
  await repo.updateThought(db, t.id, { title: 'Plan', body: 'second', body_html: null });
  await repo.updateThought(db, t.id, { title: 'Plan', body: 'third', body_html: null });
  let v = await repo.versionsOf(db, t.id);
  assert.equal(v.length, 1, 'a second save within two minutes keeps one version');
  assert.equal(v[0].body, 'first');
  await db.run('UPDATE versions SET saved_at = saved_at - 180000');
  await repo.updateThought(db, t.id, { title: 'Plan', body: 'fourth', body_html: null });
  v = await repo.versionsOf(db, t.id);
  assert.deepEqual(v.map((x) => x.body), ['third', 'first']);
  await repo.restoreVersion(db, v[1]);
  assert.equal((await repo.getThought(db, t.id))!.body, 'first');
  v = await repo.versionsOf(db, t.id);
  assert.equal(v[0].body, 'fourth', 'restore keeps the text it replaced');
  assert.equal(v.length, 3);
  const backup = await makeBackup(db, Date.now(), { versions: true });
  assert.equal(backup.versions!.length, 3);
  assert.equal((await makeBackup(db)).versions, undefined);
  const other = nodeDb();
  await repo.prepare(other);
  await restoreBackup(other, JSON.parse(JSON.stringify(backup)), async () => null);
  assert.equal((await repo.versionsOf(other, t.id)).length, 3);
  await db.run('UPDATE versions SET saved_at = ?', [Date.now() - 200 * 86_400_000]);
  assert.equal(await repo.thinAllVersions(db), 2, 'old versions thin to one a day');
  await repo.deleteThought(db, t.id);
  assert.equal((await repo.versionsOf(db, t.id)).length, 0);
}

function notionChecks(): void {
  const A = 'a'.repeat(32);
  const B = 'b'.repeat(32);
  const D = 'd'.repeat(32);
  assert.equal(notionId(`Trip plan ${A}.md`), A);
  assert.equal(notionId(`Books ${D}_all.csv`), D);
  assert.equal(notionId('plain.md'), null);
  assert.equal(titleFromPath(`Work/Trip%20plan ${A}.md`), 'Trip plan');
  assert.equal(resolvePath(`Work/Trip ${A}.md`, 'Trip%20plan/pic.png'), 'Work/Trip plan/pic.png');
  assert.equal(resolvePath('Work/Sub/x.md', '../y.md'), 'Work/y.md');
  const plan = planNotion([
    { path: `Trip plan ${A}.md`, text: `# Trip plan\n\nSee [Packing](Trip%20plan/Packing%20${B}.md) and [Books](Books%20${D}.csv).\n\n![beach](Trip%20plan/beach.png)\n\n- [ ] Book train\n\n| Day | Where |\n| --- | --- |\n| 1 | Goa |\n` },
    { path: `Trip plan/Packing ${B}.md`, text: '# Packing\n\nSocks' },
    { path: `Books ${D}.csv`, text: 'Name,Author\nDune,Herbert\n' },
    { path: `Books ${D}_all.csv`, text: 'Name,Author\nDune,Herbert\nEmma,Austen\n' },
    { path: 'Trip plan/beach.png' },
    { path: 'Trip plan/missing-ref.png' },
  ]);
  assert.equal(plan.pages, 2);
  assert.equal(plan.databases, 1);
  assert.equal(plan.pictures, 1);
  assert.equal(notionSummary(plan), '3 pages found, from your Notion export');
  const trip = plan.notes.find((n) => n.title === 'Trip plan')!;
  assert.ok(trip.body.includes('See [[Packing]] and [[Books]].'));
  assert.deepEqual(trip.pictures, ['Trip plan/beach.png']);
  assert.equal(trip.tables.length, 1);
  assert.deepEqual(trip.tables[0].rows, [['Day', 'Where'], ['1', 'Goa']]);
  assert.ok(trip.html!.includes('<ul data-type="checkbox"><li>Book train</li></ul>'));
  assert.ok(!trip.body.includes('\u0001'));
  const placed = placePictures(trip.html!, [{ uri: 'file:///m/x.png', width: 320, height: 240 }]);
  assert.ok(placed.includes('<p><img src="file:///m/x.png" width="320" height="240" /></p>'));
  assert.ok(!placePictures(trip.html!, [null]).includes('\u0001'));
  const books = plan.notes.find((n) => n.title === 'Books')!;
  assert.deepEqual(books.tables[0].rows, [['Name', 'Author'], ['Dune', 'Herbert'], ['Emma', 'Austen']]);
  assert.equal(plan.notes.find((n) => n.title === 'Packing')!.body, 'Socks');
}

async function searchWhereChecks(): Promise<void> {
  assert.deepEqual(queryWords('Tide, chart!'), ['tide', 'chart']);
  assert.equal(snippet('first line\nthe tide chart here\nlast', ['tide']), 'the tide chart here');
  const long = `${'a '.repeat(60)}tide ${'b '.repeat(60)}`;
  const cut = snippet(long, ['tide'], 40)!;
  assert.ok(cut.startsWith('…') && cut.endsWith('…') && cut.includes('tide'));
  assert.equal(snippet('nothing', ['tide']), null);
  const n = { kind: 'text', title: 'Beach', body: 'swim early' };
  assert.equal(whereFound(n, 'beach')!.where, 'title');
  assert.deepEqual(whereFound(n, 'swim'), { where: 'body', label: null, line: 'swim early' });
  assert.equal(whereFound({ ...n, kind: 'voice' }, 'swim')!.label, 'Found in what you said');
  assert.equal(whereFound({ ...n, seen_text: 'Tide table 6am' }, 'tide')!.label, 'Found in the picture');
  assert.equal(whereFound({ ...n, en_body: 'low tide' }, 'tide')!.where, 'translation');
  assert.equal(whereFound({ ...n, table_text: 'Day | Tide' }, 'tide')!.label, 'Found in a table');
  assert.equal(whereFound(n, 'swim tide'), null);
  assert.equal(whereFound(n, '  '), null);
  const db = nodeDb();
  await repo.prepare(db);
  const a = await repo.insertThought(db, { kind: 'image', title: null, body: '' });
  const b = await repo.insertThought(db, { kind: 'text', title: 'Hola', body: 'agua' });
  await repo.saveImageText(db, a.id, 'Tide table');
  await repo.saveTranslation(db, b.id, 'es', 'Hello', 'water');
  const m = await repo.imageTextFor(db, [a.id, b.id, 'none']);
  assert.equal(m.get(a.id)!.seen, 'Tide table');
  assert.equal(m.get(b.id)!.en_body, 'water');
  assert.equal(m.has('none'), false);
}

/** A new note saves itself while it is written (D82). */
async function newNoteChecks(): Promise<void> {
  const draft = (d: Partial<Draft>): Draft => ({ title: '', text: '', html: null, tables: null, ...d });
  const table = stringifyTables([newTable()]);

  // What is kept: anything written, never an empty note or an outline nobody touched.
  assert.ok(isEmpty(draft({ title: ' ', text: '\n\u200B' })));
  assert.ok(!isEmpty(draft({ html: '<html><p><img src="file:///a.jpg"/></p></html>' })), 'a picture alone is a note');
  assert.ok(!isEmpty(draft({ tables: table })), 'so is a table');
  for (const t of TEMPLATES) {
    const start = { title: t.title, text: htmlToText(t.html) };
    const respaced = start.text.replace(/\n/g, '\n\u200B\n');
    assert.ok(isUntouched(draft({ title: t.title, text: respaced, html: t.html }), start), `${t.name}: the outline alone`);
    assert.ok(!isUntouched(draft({ title: t.title, text: `${start.text} x`, html: t.html }), start), `${t.name}: with a word in it`);
    assert.ok(!isUntouched(draft({ title: t.title, text: start.text, html: t.html, tables: table }), start), `${t.name}: with a table`);
  }
  assert.ok(isUntouched(draft({ title: 'Dentist' }), { title: 'Dentist', text: '' }), "a calendar event's name is not a note yet");

  // The row it makes. Without a title or formatting it reads as a line from the capture bar would.
  assert.deepEqual(noteWords(draft({ text: 'Milk\neggs' })), { kind: 'text', title: 'Milk', body: 'eggs', body_html: null, url: null, tables: null });
  assert.deepEqual(noteWords(draft({ text: 'https://engrm.app' })), { kind: 'link', title: null, body: '', body_html: null, url: 'https://engrm.app', tables: null });
  assert.equal(noteWords(draft({ title: 'Read', text: 'see https://engrm.app' })).kind, 'link');
  assert.deepEqual(noteWords(draft({ text: 'Milk' }), true), { kind: 'text', title: null, body: 'Milk', body_html: null, url: null, tables: null }, "an event's note keeps its words as its body");
  const rich = draft({ title: 'A', text: 'b', html: '<html><p><b>b</b></p></html>', tables: table });
  assert.deepEqual([noteWords(rich).body_html, noteWords(rich).tables], [rich.html, table]);
  assert.ok(isPlainLine(draft({ text: 'call Friday 10am' }), false) && !isPlainLine(rich, false));

  // Saved again and again, one row; its own unfinished words are not versions.
  const db = nodeDb();
  await repo.prepare(db);
  let now = draft({});
  let row: NoteWords | null = null;
  let busy = 0;
  let broken = false;
  const write = async (d: Draft) => {
    assert.equal(++busy, 1, 'writes never overlap');
    await new Promise((r) => setTimeout(r, 2));
    busy -= 1;
    if (broken) throw new Error('disk full');
    const words = noteWords(d);
    await repo.putNewNote(db, { id: 'new', ...words, recall_step: 100, recall_at: 5, event_id: 'e1' }, row);
    row = words;
  };
  const saver = new DraftSaver(async () => now, write, 15, 40);
  now = draft({ title: 'Plan' });
  const first = saver.save();
  now = draft({ title: 'Plan', text: 'one https://engrm.app', tables: table });
  // Save, back and leaving the app, all before the first write is done.
  await Promise.all([first, saver.save(), saver.save(), saver.save()]);
  let all = await repo.listThoughts(db);
  assert.equal(all.length, 1, 'one note, however many saves');
  assert.deepEqual([all[0].body, all[0].kind, all[0].url, all[0].tables], ['one https://engrm.app', 'link', 'https://engrm.app', table]);
  assert.deepEqual([all[0].recall_step, all[0].recall_at, all[0].event_id], [100, 5, 'e1'], 'what it was made with stays');
  assert.equal((await repo.versionsOf(db, 'new')).length, 0);
  assert.equal((await repo.searchThoughts(db, 'engrm')).length, 1, 'found by its latest words');

  // Typing: written after a pause, and now and then without one.
  now = draft({ title: 'Plan', text: 'two' });
  saver.changed();
  assert.equal((await repo.getThought(db, 'new'))!.body, 'one https://engrm.app');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await repo.getThought(db, 'new'))!.body, 'two');
  let wrote = 0;
  const steady = new DraftSaver(async () => 0, async () => void (wrote += 1), 30, 60);
  for (let i = 0; i < 20; i += 1) {
    steady.changed();
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(wrote >= 1, 'someone who never pauses is saved too');
  steady.stop();
  const before = wrote;
  steady.changed();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(wrote, before, 'nothing more once the screen is done');

  // Slow to write: saves asked for by typing don't pile up behind each other, and the last words still get there.
  let typedLast = 0;
  let stored = 0;
  let writes = 0;
  const slow = new DraftSaver(() => typedLast, async (v) => {
    writes += 1;
    await new Promise((r) => setTimeout(r, 60));
    stored = v;
  }, 5, 10);
  for (typedLast = 1; typedLast < 25; typedLast += 1) {
    slow.changed();
    await new Promise((r) => setTimeout(r, 8));
  }
  slow.changed();
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(stored, 25, 'the last words are written');
  assert.ok(writes <= 5, `${writes} slow writes for 25 changes`);

  // A save that fails says so, and the next one still works.
  broken = true;
  now = draft({ title: 'Plan', text: 'three' });
  await assert.rejects(saver.save(), /disk full/);
  broken = false;
  await saver.save();
  assert.equal((await repo.getThought(db, 'new'))!.body, 'three');

  // Changed somewhere else in between: those words are kept as a version. In the trash: it comes back.
  await repo.updateThought(db, 'new', { title: 'Plan', body: 'from another phone', body_html: null });
  await db.run('DELETE FROM versions');
  await repo.trashThought(db, 'new');
  now = draft({ title: 'Plan', text: 'four' });
  await saver.save();
  assert.deepEqual((await repo.versionsOf(db, 'new')).map((v) => v.body), ['from another phone']);
  all = await repo.listThoughts(db);
  assert.deepEqual(all.map((t) => t.body), ['four']);
  // Its row gone altogether: it is made again rather than written to nothing.
  await repo.deleteThought(db, 'new');
  now = draft({ title: 'Plan', text: 'five' });
  await saver.save();
  assert.equal((await repo.getThought(db, 'new'))!.body, 'five');
}

/** A saved note keeps its words as they are typed, and what follows from them comes later (D83). */
async function openNoteChecks(): Promise<void> {
  const db = nodeDb();
  await repo.prepare(db);
  const t = await repo.insertThought(db, { kind: 'text', title: 'Garden', body: 'beans' });
  const w = (title: string | null, body: string): repo.Words => ({ title, body, body_html: null });
  const first = w('Garden p', 'beans');
  await repo.putWords(db, t.id, first, null);
  await repo.putWords(db, t.id, w('Garden plan', 'beans and pe'), first);
  await repo.putWords(db, t.id, w('Garden plan', 'beans and peas'), w('Garden plan', 'beans and pe'));
  const now = (await repo.getThought(db, t.id))!;
  assert.deepEqual([now.title, now.body], ['Garden plan', 'beans and peas']);
  assert.equal((await repo.searchThoughts(db, 'peas')).length, 1, 'found by its latest words');
  assert.deepEqual((await repo.versionsOf(db, t.id)).map((v) => [v.title, v.body]), [['Garden', 'beans']], 'only the words before the edit are a version');
  // Its own unfinished words are never one, however long the typing goes on.
  await db.run('UPDATE versions SET saved_at = saved_at - ?', [10 * 60_000]);
  await repo.putWords(db, t.id, w('Garden plan', 'beans and peas x'), w('Garden plan', 'beans and peas'));
  assert.equal((await repo.versionsOf(db, t.id)).length, 1);
  // The next edit starts from the words the last one ended with.
  await repo.putWords(db, t.id, w('Garden plan', 'only peas'), null);
  assert.deepEqual((await repo.versionsOf(db, t.id)).map((v) => v.body), ['beans and peas x', 'beans']);

  // Cut short, it is remembered with the title that other notes know it by.
  assert.deepEqual(await repo.unsettledNotes(db), [{ id: t.id, title: 'Garden' }]);
  await repo.putWords(db, t.id, w('Garden plans', 'only peas'), w('Garden plan', 'only peas'));
  await repo.settled(db, t.id, w('Garden plan', 'only peas'));
  assert.deepEqual(await repo.unsettledNotes(db), [{ id: t.id, title: 'Garden plan' }], 'typed on while links were made');
  await repo.settled(db, t.id, w('Garden plans', 'only peas'));
  assert.deepEqual(await repo.unsettledNotes(db), []);

  // The same words again are not a change, and a note deleted for good is not written back.
  const at = (await repo.getThought(db, t.id))!.updated_at;
  await new Promise((r) => setTimeout(r, 3));
  await repo.putWords(db, t.id, w('Garden plans', 'only peas'), null);
  assert.equal((await repo.getThought(db, t.id))!.updated_at, at);
  await repo.deleteThought(db, t.id);
  await repo.putWords(db, t.id, w('Garden', 'ghost'), null);
  assert.equal(await repo.getThought(db, t.id), null);
  assert.equal((await repo.searchThoughts(db, 'ghost')).length, 0);
  assert.deepEqual(await repo.unsettledNotes(db), []);
}

/** Local critique regression checks: transaction rollback, stale completions and the latest row. */
async function captureDraftChecks(): Promise<void> {
  const db = nodeDb();
  await repo.prepare(db);
  const bar = new CaptureDraft();
  bar.edit('Call the bank tomorrow\nAsk about the account');
  const first = bar.begin()!;
  assert.equal(bar.snapshot().words, first.words, 'words stay visible while saving');
  assert.equal(bar.begin(), null, 'a second bar cannot submit the same draft');
  assert.equal(bar.edit('new words'), false, 'typing cannot race a pending submission');
  await repo.setMeta(db, CAPTURE_DRAFT_KEY, first.words);
  // Fail after the thought and its search index have been inserted, but before
  // the draft can be cleared. The database must roll the whole transaction back.
  const broken: Db = { ...db, tx: (fn) => db.tx((tx) => fn({ ...tx, run: async (sql, params) => {
    if (sql.startsWith('UPDATE meta SET value') && params?.[1] === CAPTURE_DRAFT_KEY) throw new Error('disk full');
    await tx.run(sql, params);
  } })) };
  const note = { id: 'draft-one', kind: 'text' as const, ...splitQuick(first.words) };
  await assert.rejects(repo.insertCapturedDraft(broken, note, first.words), /disk full/);
  assert.equal(await repo.countThoughts(db), 0);
  assert.equal((await repo.searchThoughts(db, 'bank')).length, 0);
  assert.equal(await repo.getMeta(db, CAPTURE_DRAFT_KEY), first.words);
  bar.finish(first);
  assert.equal(bar.snapshot().words, first.words, 'failed save never replaces the draft');
  const second = bar.begin()!;
  bar.stored(first);
  bar.finish(first);
  assert.equal(bar.snapshot().saving, true, 'an earlier completion cannot unlock a new submission');
  await assert.rejects(repo.insertCapturedDraft(db, note, 'old draft'), /draft changed/);
  const saved = await repo.insertCapturedDraft(db, note, second.words);
  assert.equal(saved.title, 'Call the bank tomorrow');
  assert.equal(saved.body, 'Ask about the account');
  assert.equal(await repo.getMeta(db, CAPTURE_DRAFT_KEY), '');
  assert.equal(await repo.countThoughts(db), 1);
  bar.stored(second);
  bar.finish(second);
  assert.equal(bar.snapshot().words, '');
  bar.edit('Another thought');
  bar.stored(second);
  assert.equal(bar.snapshot().words, 'Another thought');
  // Repeating the committed submission cannot create another note.
  await assert.rejects(repo.insertCapturedDraft(db, { ...note, id: 'duplicate' }, second.words), /draft changed/);
  assert.equal(await repo.countThoughts(db), 1);

  const oldRequest: { query: string; tag: string | null } = { query: 'bank', tag: null };
  const newRequest = { query: 'garden', tag: null };
  const filteredRequest = { query: 'bank', tag: 'work' };
  const result = { request: oldRequest, value: [saved] };
  assert.deepEqual(forRequest(result, oldRequest), [saved]);
  assert.equal(forRequest(result, newRequest), null);
  assert.equal(forRequest(result, filteredRequest), null);
  assert.equal(forRequest(null, oldRequest), null);
  const newer = { ...saved, id: 'newer', created_at: saved.created_at + 1 };
  const notes = [newer, saved];
  assert.deepEqual(afterLatest(notes, latestNote(notes, 'newest')).map((t) => t.id), [saved.id]);
  assert.deepEqual(afterLatest([saved], saved), []);
  assert.deepEqual(afterLatest([], null), []);
  console.log('ok: capture rollback and retry, submission lock, current search and unique latest thought');
}

databaseChecks()
  .then(captureDraftChecks)
  .then(newNoteChecks)
  .then(openNoteChecks)
  .then(editorChecks)
  .then(backlinkChecks)
  .then(searchWhereChecks)
  .then(dailyChecks)
  .then(historyChecks)
  .then(notionChecks)
  .then(cryptoChecks)
  .then(shareInChecks)
  .then(todayChecks)
  .then(themeChecks)
  .then(nudgeChecks)
  .then(notebookChecks)
  .then(cloudChecks)
  .then(localChecks)
  .then(backupChecks)
  .then(searchChecks)
  .then(usageChecks)
  .then(keeperChecks)
  .then(() => console.log(`ok: backup round trip, usage counts, database, trash and local marks, projects, dates in plain words, check boxes, recall, Markdown, old-database import, cloud sync between two phones, search, text helpers, formatted notes, linker, meaning, groups and reminders (${all.length} links in fixture)`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
