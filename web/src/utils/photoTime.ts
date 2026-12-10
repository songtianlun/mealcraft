/** Wall-clock moment a photo was taken, as recorded by the camera (no timezone conversion). */
export interface PhotoTakenAt {
  date: string // YYYY-MM-DD
  time: string // HH:MM
  /** Sortable key: "YYYY-MM-DD HH:MM:SS". */
  key: string
}

const TAG_DATETIME = 0x0132
const TAG_EXIF_IFD = 0x8769
const TAG_DATETIME_ORIGINAL = 0x9003
const TAG_DATETIME_DIGITIZED = 0x9004

/**
 * Reads the capture time from a JPEG's EXIF block (DateTimeOriginal, falling back to
 * DateTimeDigitized / DateTime). Must be called on the original file — client-side
 * compression re-encodes through a canvas and drops EXIF. Returns null when unavailable.
 */
export async function readPhotoTakenAt(file: File): Promise<PhotoTakenAt | null> {
  try {
    // EXIF lives in APP1 right after SOI; 256KB comfortably covers it (incl. embedded thumbnails).
    const buf = await file.slice(0, 256 * 1024).arrayBuffer()
    const view = new DataView(buf)
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null

    let off = 2
    while (off + 4 <= view.byteLength) {
      const marker = view.getUint16(off)
      if ((marker & 0xff00) !== 0xff00) return null
      if (marker === 0xffda || marker === 0xffd9) return null // image data started; no EXIF
      const size = view.getUint16(off + 2)
      if (marker === 0xffe1 && off + 10 <= view.byteLength && view.getUint32(off + 4) === 0x45786966) {
        const raw = readExifDate(view, off + 10)
        return raw ? parseExifDate(raw) : null
      }
      off += 2 + size
    }
  } catch {
    // Unreadable or truncated file: just skip auto-fill.
  }
  return null
}

function readExifDate(view: DataView, tiff: number): string | null {
  const order = view.getUint16(tiff)
  if (order !== 0x4949 && order !== 0x4d4d) return null
  const le = order === 0x4949
  const ifd0 = readIfd(view, tiff + view.getUint32(tiff + 4, le), le)
  let original: string | null = null
  let digitized: string | null = null
  const exifPtr = ifd0.get(TAG_EXIF_IFD)
  if (exifPtr && (exifPtr.type === 4 || exifPtr.type === 13)) {
    const exif = readIfd(view, tiff + exifPtr.value, le)
    original = readAscii(view, tiff, exif.get(TAG_DATETIME_ORIGINAL))
    digitized = readAscii(view, tiff, exif.get(TAG_DATETIME_DIGITIZED))
  }
  return original || digitized || readAscii(view, tiff, ifd0.get(TAG_DATETIME))
}

interface IfdEntry {
  type: number
  count: number
  /** Raw 4-byte value field: inline value or offset from the TIFF header. */
  value: number
  /** Absolute position of the value field (for short inline ASCII). */
  valuePos: number
}

function readIfd(view: DataView, start: number, le: boolean): Map<number, IfdEntry> {
  const out = new Map<number, IfdEntry>()
  if (start + 2 > view.byteLength) return out
  const count = view.getUint16(start, le)
  for (let i = 0; i < count; i++) {
    const p = start + 2 + i * 12
    if (p + 12 > view.byteLength) break
    out.set(view.getUint16(p, le), {
      type: view.getUint16(p + 2, le),
      count: view.getUint32(p + 4, le),
      value: view.getUint32(p + 8, le),
      valuePos: p + 8,
    })
  }
  return out
}

function readAscii(view: DataView, tiff: number, entry: IfdEntry | undefined): string | null {
  if (!entry || entry.type !== 2 || entry.count < 19) return null
  const start = entry.count <= 4 ? entry.valuePos : tiff + entry.value
  if (start + entry.count > view.byteLength) return null
  let s = ''
  for (let i = 0; i < entry.count; i++) {
    const c = view.getUint8(start + i)
    if (c === 0) break
    s += String.fromCharCode(c)
  }
  return s
}

function parseExifDate(raw: string): PhotoTakenAt | null {
  // "YYYY:MM:DD HH:MM:SS" (some cameras use '-' or 'T')
  const m = raw.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  const [, y, mo, d, h, mi, sec = '00'] = m
  const year = Number(y)
  if (year < 1990 || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null
  if (Number(h) > 23 || Number(mi) > 59) return null
  const date = `${y}-${mo}-${d}`
  const time = `${h}:${mi}`
  return { date, time, key: `${date} ${time}:${sec}` }
}
