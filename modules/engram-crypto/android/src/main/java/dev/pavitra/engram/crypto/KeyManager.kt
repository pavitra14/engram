package dev.pavitra.engram.crypto

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import com.google.android.gms.auth.blockstore.Blockstore
import com.google.android.gms.auth.blockstore.RetrieveBytesRequest
import com.google.android.gms.auth.blockstore.StoreBytesData
import com.google.android.gms.tasks.Tasks
import com.google.crypto.tink.subtle.Hkdf
import java.security.KeyStore
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The one master key behind everything Engram encrypts on the phone.
 *
 * - 32 random bytes, made once. It never reaches JS: JS gets only the database subkey.
 * - Kept in the prefs file `engram_crypto`, wrapped (AES-GCM) by a key in the Android
 *   Keystore, so the file alone is useless off this phone. The prefs file is left out of
 *   Android backup and device transfer by the app's backup rules.
 * - A copy is kept in Google Block Store under `engram-master-v1`. Block Store sends it to
 *   the cloud only when the phone can encrypt it end to end (it has a screen lock), and a
 *   new phone signed in to the same Google account can read it on first launch.
 * - It is not tied to unlocking the phone or the app, so share-in, widgets and reminders
 *   keep working in the background.
 *
 * Subkeys are made with HKDF-SHA256: `engram-db` for SQLCipher, `engram-files` for files
 * and small blobs.
 */
object KeyManager {
  private const val TAG = "engram-crypto"
  private const val PREFS = "engram_crypto"
  private const val PREF_WRAPPED = "wrapped"
  private const val PREF_IV = "iv"
  private const val PREF_STATE = "state"
  private const val PREF_PENDING = "blockstore_pending"
  private const val KEYSTORE = "AndroidKeyStore"
  private const val WRAP_ALIAS = "engram_master_wrap"
  const val BLOCKSTORE_KEY = "engram-master-v1"
  private const val KEY_BYTES = 32
  private const val WAIT_SECONDS = 20L

  /** How the master key was found on this launch: kept on this phone, brought from Block Store, or made new. */
  enum class State(val label: String) { LOCAL("local"), RESTORED("restored"), NEW("new") }

  private val lock = Any()
  @Volatile private var master: ByteArray? = null
  @Volatile private var state: State = State.LOCAL

  /**
   * The master key, found or made. Safe to call from any thread but the main one (Block
   * Store waits on a Task).
   *
   * `allowNew` says there is nothing encrypted yet on this phone and no old phone's snapshot
   * is waiting. Without it, a phone with no key of its own gets an error rather than a new
   * key when Block Store can't be reached or has no key yet, because a new key could never
   * open what the old one encrypted.
   */
  fun master(context: Context, allowNew: Boolean = false): ByteArray {
    master?.let { return it }
    synchronized(lock) {
      master?.let { return it }
      val app = context.applicationContext
      val found = resolve(app, allowNew)
      master = found
      return found
    }
  }

  fun state(context: Context): State {
    master(context)
    return state
  }

  fun databaseKey(context: Context, allowNew: Boolean): ByteArray = subkey(master(context, allowNew), "engram-db")

  fun filesKey(context: Context): ByteArray = subkey(master(context), "engram-files")

  private fun subkey(master: ByteArray, info: String): ByteArray =
    Hkdf.computeHkdf("HMACSHA256", master, ByteArray(0), info.toByteArray(Charsets.UTF_8), KEY_BYTES)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun resolve(context: Context, allowNew: Boolean): ByteArray {
    val prefs = prefs(context)
    val wrapped = prefs.getString(PREF_WRAPPED, null)
    val iv = prefs.getString(PREF_IV, null)
    if (wrapped != null && iv != null) {
      val key = unwrapWithRetry(Base64.decode(wrapped, Base64.NO_WRAP), Base64.decode(iv, Base64.NO_WRAP))
      if (key != null) {
        state = State.LOCAL
        if (prefs.getBoolean(PREF_PENDING, false)) retryBlockstore(context, key)
        return key
      }
      // The Keystore no longer has the wrapping key (prefs restored onto another phone, a
      // reset). Fall through to Block Store, which is what a new phone does too.
    }

    val fromCloud = try {
      Fetched(readBlockstore(context))
    } catch (e: Exception) {
      Log.w(TAG, "Block Store could not be read", e)
      null
    }
    val cloudKey = fromCloud?.key
    if (cloudKey != null && cloudKey.size == KEY_BYTES) {
      keepLocally(context, cloudKey, pending = false)
      state = State.RESTORED
      return cloudKey
    }

    // Without `allowNew`, no key is made, whether Block Store couldn't be read or answered
    // with no key (#64). On a new phone Block Store can answer empty for a while after setup,
    // before Google has put the old phone's key back; a key made then could never open the
    // old phone's snapshot, and storing it would take the old key's place.
    if (!allowNew) {
      if (fromCloud == null) throw IllegalStateException("Block Store is not reachable and this phone has no key yet")
      throw IllegalStateException("Block Store has no key for this phone yet")
    }
    val made = ByteArray(KEY_BYTES).also { SecureRandom().nextBytes(it) }
    // Write the new key to Block Store only when it was read and found empty. If the read
    // failed, the cloud may still hold the key of an older phone, and overwriting it would
    // lose the only way to open that phone's backup; try again on a later launch.
    val stored = fromCloud != null && storeBlockstore(context, made)
    keepLocally(context, made, pending = !stored)
    state = State.NEW
    return made
  }

  private class Fetched(val key: ByteArray?)

  /** A later launch finishes what a failed first one could not: storing this phone's key in Block Store, if Block Store still has none. */
  private fun retryBlockstore(context: Context, key: ByteArray) {
    try {
      val there = readBlockstore(context)
      if (there == null) {
        if (storeBlockstore(context, key)) prefs(context).edit().putBoolean(PREF_PENDING, false).apply()
      } else if (there.contentEquals(key)) {
        prefs(context).edit().putBoolean(PREF_PENDING, false).apply()
      }
      // Block Store holds a different key: an older phone's. It is left alone, so that
      // phone's backup can still be opened; this phone's key stays local only.
    } catch (e: Exception) {
      Log.w(TAG, "Block Store still not reachable", e)
    }
  }

  private fun keepLocally(context: Context, key: ByteArray, pending: Boolean) {
    val (wrapped, iv) = wrap(key)
    prefs(context).edit()
      .putString(PREF_WRAPPED, Base64.encodeToString(wrapped, Base64.NO_WRAP))
      .putString(PREF_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
      .putBoolean(PREF_PENDING, pending)
      .apply()
  }

  // ---------- Block Store ----------

  private fun readBlockstore(context: Context): ByteArray? {
    val client = Blockstore.getClient(context)
    val request = RetrieveBytesRequest.Builder().setKeys(listOf(BLOCKSTORE_KEY)).build()
    val response = Tasks.await(client.retrieveBytes(request), WAIT_SECONDS, TimeUnit.SECONDS)
    return response.blockstoreDataMap[BLOCKSTORE_KEY]?.bytes
  }

  private fun storeBlockstore(context: Context, key: ByteArray): Boolean = try {
    val client = Blockstore.getClient(context)
    val e2e = try {
      Tasks.await(client.isEndToEndEncryptionAvailable(), WAIT_SECONDS, TimeUnit.SECONDS)
    } catch (e: Exception) {
      false
    }
    val data = StoreBytesData.Builder()
      .setBytes(key)
      .setKey(BLOCKSTORE_KEY)
      // Without end-to-end encryption the key stays on the phone (for a phone-to-phone
      // transfer) and never goes to the cloud.
      .setShouldBackupToCloud(e2e)
      .build()
    Tasks.await(client.storeBytes(data), WAIT_SECONDS, TimeUnit.SECONDS)
    true
  } catch (e: Exception) {
    Log.w(TAG, "Block Store could not keep the key", e)
    false
  }

  // ---------- Keystore wrapping ----------

  private fun wrappingKey(): SecretKey {
    val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    (store.getKey(WRAP_ALIAS, null) as? SecretKey)?.let { return it }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      // StrongBox where the phone has one; many don't, and some fail late, so any error falls back.
      try {
        return makeWrappingKey(strongBox = true)
      } catch (e: Exception) {
        Log.i(TAG, "no StrongBox, using the Keystore's usual hardware", e)
      }
    }
    return makeWrappingKey(strongBox = false)
  }

  private fun makeWrappingKey(strongBox: Boolean): SecretKey {
    val spec = KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
    if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(spec.build())
    return generator.generateKey()
  }

  private fun wrap(key: ByteArray): Pair<ByteArray, ByteArray> {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, wrappingKey())
    return cipher.doFinal(key) to cipher.iv
  }

  /**
   * The unwrapped key, or null when the wrapping key is gone for good. Any other error
   * (a Keystore that is still starting, say) is retried and then thrown: making a new key
   * then would leave the notes encrypted with the old one unreadable.
   */
  private fun unwrapWithRetry(wrapped: ByteArray, iv: ByteArray): ByteArray? {
    var last: Exception? = null
    repeat(3) { attempt ->
      try {
        return unwrap(wrapped, iv)
      } catch (e: Exception) {
        if (lostForGood(e)) {
          Log.w(TAG, "the key on this phone can't be unwrapped any more", e)
          return null
        }
        last = e
        Thread.sleep(300L * (attempt + 1))
      }
    }
    throw last ?: IllegalStateException("the key could not be unwrapped")
  }

  private fun lostForGood(e: Exception): Boolean =
    e is NoWrappingKey ||
      e is javax.crypto.AEADBadTagException ||
      e is java.security.UnrecoverableKeyException ||
      e is android.security.keystore.KeyPermanentlyInvalidatedException

  private class NoWrappingKey : Exception("no wrapping key")

  private fun unwrap(wrapped: ByteArray, iv: ByteArray): ByteArray {
    val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    val key = store.getKey(WRAP_ALIAS, null) as? SecretKey ?: throw NoWrappingKey()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
    val plain = cipher.doFinal(wrapped)
    if (plain.size != KEY_BYTES) throw NoWrappingKey()
    return plain
  }
}
