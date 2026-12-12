package dev.pavitra.engram.crypto

import com.google.crypto.tink.Aead
import com.google.crypto.tink.StreamingAead
import com.google.crypto.tink.subtle.AesGcmHkdfStreaming
import com.google.crypto.tink.subtle.AesGcmJce
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.channels.NonWritableChannelException
import java.nio.channels.SeekableByteChannel

/**
 * Engram's two sealed formats, both built from Tink's own primitives.
 *
 * - Files (photos, recordings, attachments): `ENG1` then Tink's AES256-GCM-HKDF streaming
 *   ciphertext in 4 KB segments, so a reader can seek (a video scrubbed, a long recording
 *   skipped through) without decrypting the whole file.
 * - Small blobs (the widget data, the restore point): `ENB1` then Tink's AES256-GCM.
 *
 * The magic is how a file is told apart from one that hasn't been encrypted yet, so
 * `media_path` never changes and old plain files keep working while they are migrated.
 */
object Sealed {
  val FILE_MAGIC = byteArrayOf('E'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), '1'.code.toByte())
  val BYTES_MAGIC = byteArrayOf('E'.code.toByte(), 'N'.code.toByte(), 'B'.code.toByte(), '1'.code.toByte())
  private val FILE_AAD = "engram-media-v1".toByteArray(Charsets.UTF_8)
  private val BYTES_AAD = "engram-bytes-v1".toByteArray(Charsets.UTF_8)
  private const val SEGMENT = 4096

  fun streaming(filesKey: ByteArray): StreamingAead = AesGcmHkdfStreaming(filesKey, "HMACSHA256", 32, SEGMENT, 0)

  fun aead(filesKey: ByteArray): Aead = AesGcmJce(filesKey)

  /** Whether a file starts with the file magic. A missing or short file is not encrypted. */
  fun isEncrypted(file: File): Boolean {
    if (!file.isFile || file.length() < FILE_MAGIC.size) return false
    val head = ByteArray(FILE_MAGIC.size)
    FileInputStream(file).use { input -> if (readFully(input, head) < head.size) return false }
    return head.contentEquals(FILE_MAGIC)
  }

  /** Encrypts `src` into `dest`. `dest` is written whole and then left; the caller renames it into place. */
  fun encryptFile(key: ByteArray, src: File, dest: File) {
    FileInputStream(src).use { input ->
      FileOutputStream(dest).use { raw ->
        encryptStream(key, input, raw)
        raw.flush()
        raw.fd.sync()
      }
    }
  }

  /** Writes the magic and the ciphertext of `input` to `raw`, which is left open. Returns the plaintext length. */
  fun encryptStream(key: ByteArray, input: InputStream, raw: OutputStream): Long {
    raw.write(FILE_MAGIC)
    var count = 0L
    // Tink closes the stream it writes to; keep the file open so it can be synced after.
    streaming(key).newEncryptingStream(KeepOpen(raw), FILE_AAD).use { out ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        out.write(buffer, 0, n)
        count += n
      }
    }
    return count
  }

  /** A stream of the plaintext of an encrypted file. */
  fun openDecrypting(key: ByteArray, src: File): InputStream {
    val input = FileInputStream(src)
    try {
      val head = ByteArray(FILE_MAGIC.size)
      if (readFully(input, head) < head.size || !head.contentEquals(FILE_MAGIC)) throw IllegalArgumentException("not an Engram encrypted file")
      return streaming(key).newDecryptingStream(input, FILE_AAD)
    } catch (e: Exception) {
      input.close()
      throw e
    }
  }

  fun decryptFile(key: ByteArray, src: File, dest: File) {
    openDecrypting(key, src).use { input -> FileOutputStream(dest).use { out -> input.copyTo(out, 64 * 1024) } }
  }

  /** A seekable view of the plaintext. Its size is the plaintext size. Close it to close the file. */
  fun openSeekable(key: ByteArray, src: File): SeekableByteChannel {
    val raf = RandomAccessFile(src, "r")
    try {
      return streaming(key).newSeekableDecryptingChannel(Offset(raf, FILE_MAGIC.size.toLong()), FILE_AAD)
    } catch (e: Exception) {
      raf.close()
      throw e
    }
  }

  fun sealBytes(key: ByteArray, plain: ByteArray): ByteArray = BYTES_MAGIC + aead(key).encrypt(plain, BYTES_AAD)

  fun openBytes(key: ByteArray, sealed: ByteArray): ByteArray {
    if (sealed.size < BYTES_MAGIC.size || !sealed.copyOfRange(0, BYTES_MAGIC.size).contentEquals(BYTES_MAGIC)) {
      throw IllegalArgumentException("not Engram sealed data")
    }
    return aead(key).decrypt(sealed.copyOfRange(BYTES_MAGIC.size, sealed.size), BYTES_AAD)
  }

  private fun readFully(input: InputStream, into: ByteArray): Int {
    var read = 0
    while (read < into.size) {
      val n = input.read(into, read, into.size - read)
      if (n < 0) break
      read += n
    }
    return read
  }

  private class KeepOpen(out: OutputStream) : FilterOutputStream(out) {
    override fun write(b: ByteArray, off: Int, len: Int) {
      out.write(b, off, len)
    }

    override fun close() {
      flush()
    }
  }

  /** The file with its first `skip` bytes (the magic) hidden, so Tink sees only its own ciphertext. */
  class Offset(private val raf: RandomAccessFile, private val skip: Long) : SeekableByteChannel {
    private val channel = raf.channel
    private var pos = 0L

    override fun read(dst: ByteBuffer): Int {
      val n = channel.read(dst, skip + pos)
      if (n > 0) pos += n
      return n
    }

    override fun write(src: ByteBuffer): Int = throw NonWritableChannelException()

    override fun position(): Long = pos

    override fun position(newPosition: Long): SeekableByteChannel {
      require(newPosition >= 0) { "negative position" }
      pos = newPosition
      return this
    }

    override fun size(): Long = (channel.size() - skip).coerceAtLeast(0)

    override fun truncate(size: Long): SeekableByteChannel = throw NonWritableChannelException()

    override fun isOpen(): Boolean = channel.isOpen

    override fun close() {
      raf.close()
    }
  }
}
