import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { Button } from '../../shared/ui/Button'
import { processProductImage } from './image-processor'
import { Message } from './shared'

export function ProductImagePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string | null
  onChange: (next: string | null) => void
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [removeBg, setRemoveBg] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function processFile(file: File, stripBg: boolean) {
    setBusy(true)
    setError(null)
    try {
      const processed = await processProductImage(file, stripBg)
      onChange(processed)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo procesar la imagen.')
    } finally {
      setBusy(false)
    }
  }

  function handleSelect(file: File | undefined) {
    if (!file) return
    setSourceFile(file)
    void processFile(file, removeBg)
  }

  function handleToggleBg(next: boolean) {
    setRemoveBg(next)
    if (sourceFile) void processFile(sourceFile, next)
  }

  return (
    <div className="vf-img-picker">
      <div className="vf-img-picker-preview" aria-label="Vista previa en tienda">
        {value ? (
          <img src={value} alt="Vista previa del producto" />
        ) : (
          <span className="vf-img-picker-placeholder">
            <ImagePlus size={22} aria-hidden />
            <small>Sin foto</small>
          </span>
        )}
      </div>

      <div className="vf-img-picker-controls">
        <span className="vf-img-picker-title">Imagen para la tienda <span className="commerce-helper">(opcional · PNG/JPG/WebP)</span></span>
        <div className="commerce-order-actions">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Seleccionar imagen del producto"
            disabled={disabled || busy}
            onChange={event => {
              handleSelect(event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || busy}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus size={15} aria-hidden /> {busy ? 'Procesando…' : value ? 'Cambiar foto' : 'Subir foto'}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              disabled={disabled || busy}
              onClick={() => { setSourceFile(null); setError(null); onChange(null) }}
            >
              <Trash2 size={15} aria-hidden /> Quitar
            </Button>
          )}
        </div>
        <label className="commerce-check vf-img-picker-toggle">
          <input
            type="checkbox"
            checked={removeBg}
            disabled={disabled || busy}
            onChange={event => handleToggleBg(event.currentTarget.checked)}
          />
          Quitar fondo blanco automáticamente (recorte desde bordes)
        </label>
        {error && <Message type="error">{error}</Message>}
      </div>
    </div>
  )
}
