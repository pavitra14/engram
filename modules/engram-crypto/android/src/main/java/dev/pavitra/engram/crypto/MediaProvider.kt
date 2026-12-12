package dev.pavitra.engram.crypto

import android.annotation.TargetApi
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.provider.OpenableColumns
import android.system.ErrnoException
import android.system.OsConstants
import android.util.Log
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException
import java.nio.ByteBuffer
import java.nio.channels.SeekableByteChannel

/**
 * Serves Engram's photos, recordings and attachments decrypted as they are read, so no
 * plain copy is written for viewing, playing, reading words or sharing.
 *
 * `content://<package>.media/<name>` maps to `files/media/<name>` and nothing else: names
 * with a slash or `..` are refused. A file that hasn't been encrypted yet is served as it
 * is. On Android 8 and later an encrypted file comes through a proxy descriptor, which can
 * seek; on Android 7 through a pipe, which can't.
 *
 * Not exported. The app reads through it directly; other apps only through the one-time
 * read grant that comes with a share or an open.
 */
class MediaProvider : ContentProvider() {
  private var thread: HandlerThread? = null

  override fun onCreate(): Boolean = true

  // Reads arrive on binder threads, several at once; one handler thread serves them all.
  @Synchronized
  private fun handler(): Handler {
    val t = thread ?: HandlerThread("engram-media").also {
      it.start()
      thread = it
    }
    return Handler(t.looper)
  }

  private fun fileFor(uri: Uri): File {
    val context = context ?: throw FileNotFoundException("not ready")
    return mediaFile(context, uri.lastPathSegment ?: "")
  }

  override fun getType(uri: Uri): String = mimeFor(uri.lastPathSegment ?: "")

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
    val file = fileFor(uri)
    val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    val cursor = MatrixCursor(columns)
    val row = columns.map { column ->
      when (column) {
        OpenableColumns.DISPLAY_NAME -> file.name
        OpenableColumns.SIZE -> plainSize(file)
        else -> null
      }
    }
    cursor.addRow(row.toTypedArray())
    return cursor
  }

  private fun plainSize(file: File): Long? {
    if (!Sealed.isEncrypted(file)) return file.length()
    val context = context ?: return null
    return try {
      Sealed.openSeekable(KeyManager.filesKey(context), file).use { it.size() }
    } catch (e: Exception) {
      null
    }
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("read only")
    val context = context ?: throw FileNotFoundException("not ready")
    val file = fileFor(uri)
    if (!file.isFile) throw FileNotFoundException(file.name)
    if (!Sealed.isEncrypted(file)) return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val key = try {
      KeyManager.filesKey(context)
    } catch (e: Exception) {
      throw FileNotFoundException("the key is not available")
    }
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) proxy(context, key, file) else pipe(key, file)
  }

  @TargetApi(Build.VERSION_CODES.O)
  private fun proxy(context: Context, key: ByteArray, file: File): ParcelFileDescriptor {
    val channel = try {
      Sealed.openSeekable(key, file)
    } catch (e: Exception) {
      throw FileNotFoundException("could not open ${file.name}")
    }
    return try {
      val storage = context.getSystemService(StorageManager::class.java)
      storage.openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY, Reader(channel), handler())
    } catch (e: Exception) {
      // The channel holds the file open; nothing else will close it.
      channel.close()
      throw FileNotFoundException("could not serve ${file.name}")
    }
  }

  @TargetApi(Build.VERSION_CODES.O)
  /** Answers reads at any offset from the seekable decrypting channel. Calls arrive on one thread. */
  private class Reader(private val channel: SeekableByteChannel) : ProxyFileDescriptorCallback() {
    override fun onGetSize(): Long = try {
      channel.size()
    } catch (e: Exception) {
      throw ErrnoException("size", OsConstants.EIO)
    }

    override fun onRead(offset: Long, size: Int, data: ByteArray): Int {
      try {
        channel.position(offset)
        val buffer = ByteBuffer.wrap(data, 0, size)
        while (buffer.hasRemaining()) {
          if (channel.read(buffer) <= 0) break
        }
        return buffer.position()
      } catch (e: Exception) {
        Log.w("engram-crypto", "read failed", e)
        throw ErrnoException("read", OsConstants.EIO)
      }
    }

    override fun onRelease() {
      try {
        channel.close()
      } catch (e: Exception) {
        // Nothing to do.
      }
    }
  }

  /** Android 7: decrypt into a pipe on a worker thread. A reader that closes early just ends the copy. */
  private fun pipe(key: ByteArray, file: File): ParcelFileDescriptor {
    val (read, write) = ParcelFileDescriptor.createReliablePipe()
    Thread {
      try {
        Sealed.openDecrypting(key, file).use { input ->
          ParcelFileDescriptor.AutoCloseOutputStream(write).use { out -> input.copyTo(out, 64 * 1024) }
        }
      } catch (e: Exception) {
        try {
          write.closeWithError(e.message ?: "decrypt failed")
        } catch (ignored: Exception) {
          // The reader is gone.
        }
      }
    }.start()
    return read
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  companion object {
    fun authority(context: Context): String = "${context.packageName}.media"

    fun mediaDir(context: Context): File = File(context.filesDir, "media")

    /** Only a bare name inside files/media. */
    fun mediaFile(context: Context, name: String): File {
      if (name.isEmpty() || name.contains('/') || name.contains('\\') || name == "." || name == ".." || name.contains('\u0000')) {
        throw FileNotFoundException("bad name")
      }
      val dir = mediaDir(context).canonicalFile
      val file = File(dir, name).canonicalFile
      if (file.parentFile != dir) throw FileNotFoundException("bad name")
      return file
    }

    fun uriFor(context: Context, name: String): Uri =
      Uri.Builder().scheme("content").authority(authority(context)).appendPath(name).build()

    fun mimeFor(name: String): String {
      val ext = name.substringAfterLast('.', "").lowercase()
      return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
  }
}
