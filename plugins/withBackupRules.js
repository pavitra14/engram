/**
 * Android backup rules for Engram (#50).
 *
 * Google's cloud backup gets one file: files/backup/engram-notes.json.gz.enc, the
 * snapshot that src/lib/restorePoint.ts writes, sealed with this phone's key. It is
 * sent only when the backup itself is end-to-end encrypted (a screen lock is set), so
 * Google can read neither layer. The database, pictures and the key's wrapped copy are
 * never sent to the cloud.
 *
 * A cable or Wi-Fi transfer to a new phone (device-to-device) also copies the database
 * and the media folder, since nothing leaves the two phones. The key moves through
 * Block Store, never through these rules, and the keystore-wrapped copy in shared
 * preferences is left out because it cannot be opened on another phone.
 *
 * expo-secure-store's own rules are switched off in app.json; this plugin replaces them.
 */
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const EXTRACTION = 'engram_data_extraction_rules';
const FULL = 'engram_backup_rules';

const extractionXml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/withBackupRules.js. Edit the plugin, not this file. -->
<data-extraction-rules>
  <cloud-backup disableIfNoEncryptionCapabilities="true">
    <include domain="file" path="backup/" />
  </cloud-backup>
  <device-transfer>
    <include domain="database" path="engram-v3.sqlite" />
    <include domain="database" path="engram-v3.sqlite-wal" />
    <include domain="database" path="engram-v3.sqlite-shm" />
    <!-- Older installs keep the database in files/ (PowerSync's earlier default). -->
    <include domain="file" path="engram-v3.sqlite" />
    <include domain="file" path="engram-v3.sqlite-wal" />
    <include domain="file" path="engram-v3.sqlite-shm" />
    <include domain="file" path="media/" />
    <include domain="file" path="backup/" />
  </device-transfer>
</data-extraction-rules>
`;

// Android 11 and older read this one; only an encrypted backup carries the snapshot.
const fullXml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/withBackupRules.js. Edit the plugin, not this file. -->
<full-backup-content>
  <include domain="file" path="backup/" requireFlags="clientSideEncryption" />
</full-backup-content>
`;

function withRuleFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${EXTRACTION}.xml`), extractionXml);
      fs.writeFileSync(path.join(dir, `${FULL}.xml`), fullXml);
      return c;
    },
  ]);
}

function withRuleAttributes(config) {
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    if (!app) throw new Error('withBackupRules: the manifest has no <application>.');
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupOnly'] = 'true';
    app.$['android:dataExtractionRules'] = `@xml/${EXTRACTION}`;
    app.$['android:fullBackupContent'] = `@xml/${FULL}`;
    return c;
  });
}

module.exports = function withBackupRules(config) {
  return withRuleAttributes(withRuleFiles(config));
};
