import { api } from '../api/client'

/**
 * Compresses large camera photos client-side (max 1600px, quality 0.85 JPEG)
 * while preserving GIF animations or small PNG/WebP files, then uploads to S3.
 */
export async function compressAndUploadImage(
  file: File,
  scope: 'dishes' | 'logs'
): Promise<string> {
  const prepared = await prepareImageForUpload(file)
  const res = await api.uploadImage(prepared.blob, scope, prepared.filename)
  return res.url
}

async function prepareImageForUpload(file: File): Promise<{ blob: Blob; filename: string }> {
  // Keep GIFs intact and skip re-encoding tiny images under 350KB.
  if (file.type === 'image/gif' || file.size <= 350 * 1024) {
    return { blob: file, filename: file.name || 'image.jpg' }
  }

  try {
    const bitmap = await loadImageElement(file)
    const maxEdge = 1600
    let w = bitmap.naturalWidth || bitmap.width
    let h = bitmap.naturalHeight || bitmap.height
    if (!w || !h) {
      return { blob: file, filename: file.name || 'image.jpg' }
    }

    if (w > maxEdge || h > maxEdge) {
      const ratio = Math.min(maxEdge / w, maxEdge / h)
      w = Math.max(1, Math.round(w * ratio))
      h = Math.max(1, Math.round(h * ratio))
    }

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { blob: file, filename: file.name || 'image.jpg' }
    }
    ctx.drawImage(bitmap, 0, 0, w, h)

    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    )
    if (!outBlob || outBlob.size >= file.size) {
      return { blob: file, filename: file.name || 'image.jpg' }
    }
    const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '')
    return { blob: outBlob, filename: `${baseName}.jpg` }
  } catch {
    return { blob: file, filename: file.name || 'image.jpg' }
  }
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = (err) => {
      URL.revokeObjectURL(url)
      reject(err)
    }
    img.src = url
  })
}
