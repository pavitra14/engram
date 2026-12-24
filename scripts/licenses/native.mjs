/**
 * The libraries Engram's Android side uses that no JavaScript package's license file covers.
 * Taken from the build.gradle files of the installed packages and of modules/. Google's own
 * closed parts (ML Kit, Play in-app updates, Block Store) come under Google's terms and are
 * not open source, so they are not here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (name) => readFileSync(join(import.meta.dirname, name), 'utf8');

/** The Apache License 2.0, the same text Engram's own LICENSE file holds. */
export const APACHE_2 = file('../../LICENSE');

const MIT = (copyright) => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** The three-clause BSD license, or the two-clause one without `names`. */
const BSD = (copyright, names) => `${copyright}

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
${names ? `
3. Neither the name of ${names} nor the names of its contributors may be used
   to endorse or promote products derived from this software without specific
   prior written permission.
` : ''}
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
`;

/** Packages with no JavaScript in the bundle but native code in the app. */
export const NATIVE_ONLY_PACKAGES = ['expo-system-ui', 'expo-image-loader'];

/** Packages published without a license file, and the package of the same authors that has it. */
export const SAME_AUTHORS = [
  [/^(@expo\/|expo-)/, 'expo'],
  [/^(@react-native\/|metro-)/, 'react-native'],
  [/^standard-navigation$/, 'warn-once'],
];

export const NATIVE = [
  { name: 'Android Image Cropper', by: 'Arthur Teplitzki, CanHub and others', license: 'Apache-2.0' },
  { name: 'AndroidSVG', by: 'Paul LeBeau, Cave Rock Software Ltd.', license: 'Apache-2.0' },
  { name: 'AndroidX, Jetpack Compose and Media3', by: 'The Android Open Source Project', license: 'Apache-2.0' },
  { name: 'Apache Commons Codec and Commons IO', by: 'The Apache Software Foundation', license: 'Apache-2.0' },
  { name: 'Brotli decoder', license: 'MIT', text: MIT('Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.') },
  { name: 'cpuinfo', license: 'BSD-2-Clause', text: BSD('Copyright (c) 2019 Google LLC\nCopyright (c) 2017-2018 Facebook Inc.\nCopyright (C) 2012-2017 Georgia Institute of Technology\nCopyright (C) 2010-2012 Marat Dukhan') },
  { name: 'ExecuTorch', license: 'BSD-3-Clause', text: file('executorch.txt') },
  { name: 'fbjni, Folly and SoLoader', by: 'Meta Platforms, Inc. and affiliates', license: 'Apache-2.0' },
  { name: 'Firebase Cloud Messaging for Android', by: 'Google LLC', license: 'Apache-2.0' },
  { name: 'Fresco, Hermes and Yoga', license: 'MIT', text: MIT('Copyright (c) Facebook, Inc. and its affiliates.') },
  { name: 'Glide', license: 'BSD-2-Clause, with parts under MIT and Apache-2.0', text: `${BSD('Copyright 2014 Google, Inc. All rights reserved.')}\nThe GIF decoder: ${MIT('Copyright (c) 2013 Xcellent Creations, Inc.')}\nThe disk cache (Copyright 2012 Jake Wharton, Copyright 2011 The Android Open Source Project) is under the Apache License 2.0, shown under Material Components for Android.` },
  { name: 'KleidiAI', by: 'Arm Limited and/or its affiliates', license: 'Apache-2.0' },
  { name: 'Kotlin and kotlinx.coroutines', by: 'JetBrains s.r.o. and Kotlin Programming Language contributors', license: 'Apache-2.0' },
  { name: 'Material Components for Android', by: 'Google LLC', license: 'Apache-2.0' },
  { name: 'OkHttp, Okio and zstd-kmp', by: 'Square, Inc.', license: 'Apache-2.0' },
  { name: 'OpenSSL', by: 'The OpenSSL Project Authors', license: 'Apache-2.0' },
  { name: 'PCRE2', license: 'BSD-3-Clause', text: file('pcre2.txt') },
  { name: 'pthreadpool', license: 'BSD-2-Clause', text: BSD('Copyright 2019 Google LLC\nCopyright (c) 2017 Facebook Inc.\nCopyright (c) 2015-2017 Georgia Institute of Technology\nAll rights reserved.') },
  { name: 'RE2', license: 'BSD-3-Clause', text: BSD('Copyright (c) 2009 The RE2 Authors. All rights reserved.', 'Google Inc.') },
  { name: 'ShortcutBadger', by: 'Leo Lin', license: 'Apache-2.0' },
  { name: 'SQLCipher', license: 'BSD-3-Clause', text: file('sqlcipher.txt') },
  { name: 'SQLite', license: 'Public domain', text: 'SQLite is in the public domain. Its authors give, in place of a legal notice, a blessing:\n\nMay you do good and not evil.\nMay you find forgiveness for yourself and forgive others.\nMay you share freely, never taking more than you give.' },
  { name: 'TagSoup', by: 'John Cowan', license: 'Apache-2.0' },
  { name: 'Tink', by: 'Google LLC', license: 'Apache-2.0' },
  { name: 'XNNPACK', license: 'BSD-3-Clause', text: BSD('Copyright (c) Facebook, Inc. and its affiliates.\nCopyright 2019-2025 Google LLC\nAll rights reserved.', 'the copyright holder') },
];
