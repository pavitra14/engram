import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dot, MODEL_ID, pickBar, spread } from '@/lib/meaning.logic';
import { embedText, loadModel } from '@/lib/semantic';
import { type, useTheme } from '@/theme';

type Pair = { label: string; lang: string; a: string; b: string };

/**
 * Debug only (engram://meaning-report): embeds the made-up sentence pairs in
 * scripts/fixtures/meaning-pairs.json and logs how the similarities spread per
 * kind of pair and per language, with timings. It logs numbers only and never
 * reads a person's notes. In a release build it shows nothing.
 */
export default function MeaningReport() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [lines, setLines] = useState<string[]>(__DEV__ ? ['Running...'] : ['Not available in this build.']);

  useEffect(() => {
    if (!__DEV__) return;
    let live = true;
    (async () => {
      const out: string[] = [];
      const log = (s: string) => {
        out.push(s);
        console.log(`engram: meaning-report ${s}`);
      };
      try {
        const pairs = require('../../scripts/fixtures/meaning-pairs.json') as Pair[];
        const t0 = Date.now();
        await loadModel();
        const loadMs = Date.now() - t0;
        const byBucket = new Map<string, number[]>();
        const byLang = new Map<string, number[]>();
        const short: number[] = [];
        const mem = (globalThis as { performance?: { memory?: { usedJSHeapSize: number } } }).performance?.memory?.usedJSHeapSize;
        const embedTimes: number[] = [];
        for (const p of pairs) {
          const s = Date.now();
          const a = await embedText(p.a);
          embedTimes.push(Date.now() - s);
          const b = await embedText(p.b);
          if (!a || !b) continue;
          const cos = dot(a, b);
          const key = p.label;
          byBucket.set(key, [...(byBucket.get(key) ?? []), cos]);
          byBucket.set(`${key}/${p.lang}`, [...(byBucket.get(`${key}/${p.lang}`) ?? []), cos]);
          byLang.set(p.lang, [...(byLang.get(p.lang) ?? []), cos]);
          if (p.lang === 'short') short.push(cos);
        }
        log(`model ${MODEL_ID} loaded in ${loadMs} ms; embed one note median ${[...embedTimes].sort((x, y) => x - y)[Math.floor(embedTimes.length / 2)]} ms${mem ? `; js heap ${Math.round(mem / 1e6)} MB` : ''}`);
        for (const [k, v] of [...byBucket].sort()) log(`${k} ${JSON.stringify(spread(v))}`);
        const get = (k: string) => byBucket.get(k) ?? [];
        const dup = get('duplicate');
        const para = get('paraphrase');
        const rel = get('related');
        const none = get('unrelated');
        log(`suggested bars: search ${pickBar([...para, ...dup], none, 0.5)}; related ${pickBar([...para, ...dup, ...rel], none, 0.5)}; duplicate ${pickBar(dup, [...para, ...rel, ...none], 2)}; tag vote ${pickBar([...para, ...dup], [...rel, ...none], 0.5)}`);
      } catch (e) {
        log(`error ${e instanceof Error ? e.message : String(e)}`);
      }
      if (live) setLines(out);
    })();
    return () => {
      live = false;
    };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 16 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }}>
        {lines.map((l, i) => (
          <Text key={i} style={[type.small, { color: c.ink }]}>
            {l}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}
