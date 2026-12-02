const MAX_FILE_BYTES = 8 * 1024 * 1024
const MAX_DIMENSION = 480
const MAX_DATA_URL_LENGTH = 340_000

function isNearWhite(r: number, g: number, b: number, threshold = 222, maxSpread = 28) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  return min >= threshold && max - min <= maxSpread
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) {
  const dr = r1 - r2
  const dg = g1 - g2
  const db = b1 - b2
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

function stripLightBackground(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const img = ctx.getImageData(0, 0, width, height)
  const data = img.data
  const total = width * height
  const visited = new Uint8Array(total)
  const removed = new Uint8Array(total)

  // Sample average light color from opaque near-white corners to handle slightly off-white studios
  const cornerCoords = [
    [0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1],
  ]
  let refR = 250
  let refG = 250
  let refB = 250
  let lightCorners = 0
  let sumR = 0
  let sumG = 0
  let sumB = 0
  for (const [cx, cy] of cornerCoords) {
    const idx = (cy * width + cx) * 4
    if (data[idx + 3] > 200 && isNearWhite(data[idx], data[idx + 1], data[idx + 2], 205, 36)) {
      sumR += data[idx]
      sumG += data[idx + 1]
      sumB += data[idx + 2]
      lightCorners++
    }
  }
  if (lightCorners > 0) {
    refR = sumR / lightCorners
    refG = sumG / lightCorners
    refB = sumB / lightCorners
  }

  const matchesBg = (pixelIdx: number) => {
    const i = pixelIdx * 4
    const a = data[i + 3]
    if (a < 20) return true
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (isNearWhite(r, g, b, 224, 28)) return true
    if (lightCorners > 0 && colorDist(r, g, b, refR, refG, refB) <= 34 && Math.min(r, g, b) >= 200) return true
    return false
  }

  // BFS flood-fill starting strictly from image perimeter so internal white packaging stays untouched
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  const enqueue = (p: number) => {
    if (visited[p]) return
    if (!matchesBg(p)) return
    visited[p] = 1
    removed[p] = 1
    queue[tail++] = p
  }

  for (let x = 0; x < width; x++) {
    enqueue(x)
    enqueue((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(y * width)
    enqueue(y * width + (width - 1))
  }

  while (head < tail) {
    const p = queue[head++]
    const x = p % width
    const y = (p - x) / width
    if (x > 0) enqueue(p - 1)
    if (x < width - 1) enqueue(p + 1)
    if (y > 0) enqueue(p - width)
    if (y < height - 1) enqueue(p + width)
  }

  // Apply transparency to flood-filled exterior background
  for (let p = 0; p < total; p++) {
    if (removed[p]) data[p * 4 + 3] = 0
  }

  // Soft 1px edge feathering on foreground pixels touching removed background
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x
      if (removed[p]) continue
      const touchesBg = removed[p - 1] || removed[p + 1] || removed[p - width] || removed[p + width]
      if (!touchesBg) continue
      const i = p * 4
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
      if (lum > 205 && spread < 35) {
        data[i + 3] = Math.round(data[i + 3] * 0.35)
      }
    }
  }

  ctx.putImageData(img, 0, 0)

  // Auto-trim transparent border with 6% clean breathing padding
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 24) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

function loadFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la imagen seleccionada.'))
    }
    img.src = url
  })
}

function encodeCanvas(canvas: HTMLCanvasElement): string {
  const attempts: Array<[string, number]> = [
    ['image/webp', 0.86],
    ['image/webp', 0.72],
    ['image/webp', 0.58],
    ['image/png', 1],
  ]
  for (const [mime, quality] of attempts) {
    const encoded = canvas.toDataURL(mime, quality)
    if (encoded.startsWith(`data:${mime};base64,`) && encoded.length <= MAX_DATA_URL_LENGTH) {
      return encoded
    }
  }
  throw new Error('La imagen es demasiado pesada incluso comprimida. Prueba con una foto más pequeña.')
}

export async function processProductImage(file: File, removeWhiteBg = true): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/u.test(file.type)) {
    throw new Error('Solo se admiten imágenes PNG, JPG o WebP.')
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('La imagen supera el límite de 8 MB.')
  }

  const image = await loadFileAsImage(file)
  const scale = Math.min(1, MAX_DIMENSION / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))

  const work = document.createElement('canvas')
  work.width = width
  work.height = height
  const ctx = work.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('El navegador no soporta procesamiento de imágenes.')
  ctx.drawImage(image, 0, 0, width, height)

  if (!removeWhiteBg) {
    return encodeCanvas(work)
  }

  const bounds = stripLightBackground(ctx, width, height)
  if (!bounds) return encodeCanvas(work)

  const pad = Math.round(Math.max(bounds.w, bounds.h) * 0.06)
  const outW = Math.min(MAX_DIMENSION, bounds.w + pad * 2)
  const outH = Math.min(MAX_DIMENSION, bounds.h + pad * 2)
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const outCtx = out.getContext('2d')
  if (!outCtx) return encodeCanvas(work)
  outCtx.drawImage(work, bounds.x, bounds.y, bounds.w, bounds.h, pad, pad, outW - pad * 2, outH - pad * 2)
  return encodeCanvas(out)
}
