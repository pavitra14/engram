package dev.pavitra.engram.crypto

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile

/**
 * Engram's encryption on the phone, for JS. The master key stays in Kotlin; JS gets the
 * database subkey (as hex, for SQLCipher) and asks for everything else by path.
 *
 * Paths may be plain paths or file:// URIs. Every write goes to a `.tmp` beside its
 * target and is renamed into place, so a crash never leaves half a file under the real name.
 */
class EngramCryptoModule : Module() {
  private fun context(): Context = appContext.reactContext?.applicationContext ?: throw Exception("The app is not ready")

  private fun fileOf(path: String): File {
    val p = if (path.startsWith("file://")) Uri.parse(path).path ?: "" else path
    if (p.isEmpty()) throw Exception("No file")
    return File(p)
  }

  private fun filesKey(): ByteArray = KeyManager.filesKey(context())

  /** Reads a file:// or content:// address, or a plain path. */
  private fun openSource(source: String): InputStream =
    if (source.startsWith("content://")) {
      context().contentResolver.openInputStream(Uri.parse(source)) ?: throw Exception("The file could not be opened")
    } else {
      FileInputStream(fileOf(source))
    }

  /** Writes `dest.tmp` with `write`, syncs it, and renames it over `dest`. */
  private fun replaceWith(dest: File, write: (OutputStream) -> Unit) {
    val tmp = File(dest.parentFile, dest.name + ".tmp")
    try {
      FileOutputStream(tmp).use { out ->
        write(out)
        out.flush()
        out.fd.sync()
      }
      if (!tmp.renameTo(dest)) throw Exception("Could not move the file into place")
    } finally {
      if (tmp.exists()) tmp.delete()
    }
  }

  /** Encrypts what `input` yields into `dest`, returning the plaintext length. */
  private fun sealStream(input: InputStream, dest: File): Long {
    val key = filesKey()
    var count = 0L
    replaceWith(dest) { raw -> count = Sealed.encryptStream(key, input, raw) }
    return count
  }

  /**
   * Encrypts a plain file where it stands. The new file is checked before it replaces the
   * old one: its plaintext size and its first and last 4 KB must match.
   */
  private fun sealInPlace(file: File): Long {
    if (!file.isFile) throw Exception("No such file")
    if (Sealed.isEncrypted(file)) return -1
    val key = filesKey()
    val tmp = File(file.parentFile, file.name + ".enc.tmp")
    try {
      Sealed.encryptFile(key, file, tmp)
      verify(key, file, tmp)
      if (!tmp.renameTo(file)) throw Exception("Could not move the file into place")
    } finally {
      if (tmp.exists()) tmp.delete()
    }
    return file.length()
  }

  private fun verify(key: ByteArray, plain: File, sealed: File) {
    val size = plain.length()
    Sealed.openSeekable(key, sealed).use { channel ->
      if (channel.size() != size) throw Exception("The encrypted copy is the wrong size")
      val chunk = minOf(4096L, size).toInt()
      for (start in listOf(0L, maxOf(0L, size - chunk))) {
        val want = ByteArray(chunk)
        RandomAccessFile(plain, "r").use { raf ->
          raf.seek(start)
          raf.readFully(want)
        }
        val got = java.nio.ByteBuffer.allocate(chunk)
        channel.position(start)
        while (got.hasRemaining()) if (channel.read(got) <= 0) break
        if (!got.array().contentEquals(want)) throw Exception("The encrypted copy does not read back")
      }
    }
  }

  private fun startWithGrant(intent: Intent, uri: Uri, chooserTitle: String?) {
    intent.clipData = ClipData.newRawUri("", uri)
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    val launch = if (chooserTitle != null) Intent.createChooser(intent, chooserTitle).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) else intent
    val activity = appContext.currentActivity
    if (activity != null) {
      activity.startActivity(launch)
    } else {
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context().startActivity(launch)
    }
  }

  private fun mediaUriOf(path: String): Uri {
    val file = fileOf(path)
    val context = context()
    val inMedia = MediaProvider.mediaFile(context, file.name)
    if (inMedia.canonicalPath != file.canonicalPath) throw Exception("Not one of Engram's files")
    return MediaProvider.uriFor(context, file.name)
  }

  override fun definition() = ModuleDefinition {
    Name("EngramCrypto")

    /** The SQLCipher key as a raw key string, so SQLCipher skips its slow passphrase step. */
    AsyncFunction("databaseKey") { allowNew: Boolean ->
      val hex = KeyManager.databaseKey(context(), allowNew).joinToString("") { "%02x".format(it) }
      "x'$hex'"
    }

    AsyncFunction("keyState") {
      KeyManager.state(context()).label
    }

    /** Encrypts a file:// or content:// source into `dest` and returns the plaintext size in bytes. */
    AsyncFunction("encryptFile") { source: String, dest: String ->
      openSource(source).use { input -> sealStream(input, fileOf(dest)).toDouble() }
    }

    /** Encrypts a plain file in place, checked before it replaces the original. -1 when it already was. */
    AsyncFunction("sealInPlace") { path: String ->
      sealInPlace(fileOf(path)).toDouble()
    }

    /** Writes the plaintext of a file (encrypted or not) to `dest`. For exports; the caller deletes `dest` after. */
    AsyncFunction("decryptFile") { source: String, dest: String ->
      val src = fileOf(source)
      val out = fileOf(dest)
      if (Sealed.isEncrypted(src)) Sealed.decryptFile(filesKey(), src, out) else src.copyTo(out, overwrite = true)
      Unit
    }

    AsyncFunction("encryptBytes") { base64: String ->
      Base64.encodeToString(Sealed.sealBytes(filesKey(), Base64.decode(base64, Base64.NO_WRAP)), Base64.NO_WRAP)
    }

    AsyncFunction("decryptBytes") { base64: String ->
      Base64.encodeToString(Sealed.openBytes(filesKey(), Base64.decode(base64, Base64.NO_WRAP)), Base64.NO_WRAP)
    }

    Function("isEncrypted") { path: String ->
      try {
        Sealed.isEncrypted(fileOf(path))
      } catch (e: Exception) {
        false
      }
    }

    /** The first `count` bytes of a file as Latin-1 text, or "" when there is no file. Used to tell a plain SQLite file. */
    Function("fileHeader") { path: String, count: Int ->
      val file = fileOf(path)
      if (!file.isFile) return@Function ""
      val head = ByteArray(count.coerceIn(0, 64))
      val n = FileInputStream(file).use { input -> input.read(head) }
      if (n <= 0) "" else String(head, 0, n, Charsets.ISO_8859_1)
    }

    /** Moves `source` over `dest` (same folder, so the rename is atomic). */
    Function("replaceFile") { source: String, dest: String ->
      val from = fileOf(source)
      val to = fileOf(dest)
      if (!from.renameTo(to)) throw Exception("Could not move the file into place")
    }

    /** The content:// address the app reads one of its own media files through. */
    Function("contentUri") { path: String ->
      mediaUriOf(path).toString()
    }

    AsyncFunction("shareUri") { path: String, mime: String ->
      val uri = mediaUriOf(path)
      val intent = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
      startWithGrant(intent, uri, "Share")
    }

    AsyncFunction("openUri") { path: String, mime: String ->
      val uri = mediaUriOf(path)
      val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
      startWithGrant(intent, uri, null)
    }
  }
}
