import { useEffect, useRef, useState } from 'react'
import { DEMO, getExportText } from '../api'

interface Props {
  csvUrl: string
  jsonUrl: string
  /** File name without extension. */
  fileName: string
  /** PNG of the graph as a data URL. */
  getPng: () => string | null
}

type Preview = { name: string; type: string } & ({ text: string } | { image: string })

function save(href: string, name: string) {
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
}

export default function ExportPanel({ csvUrl, jsonUrl, fileName, getPng }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null)

  async function openText(url: string, extension: 'csv' | 'json') {
    const text = await getExportText(url)
    const type = extension === 'csv' ? 'text/csv' : 'application/json'
    setPreview({ name: `${fileName}.${extension}`, type, text })
  }

  function onPng() {
    const image = getPng()
    if (!image) return
    if (DEMO) setPreview({ name: `${fileName}.png`, type: 'image/png', image })
    else save(image, `${fileName}.png`)
  }

  return (
    <section className="panel" aria-labelledby="export-title">
      <h2 id="export-title" className="panel__title">
        Export current view
      </h2>
      <div className="button-row">
        {DEMO ? (
          <>
            <button type="button" className="button" onClick={() => void openText(csvUrl, 'csv')}>
              Ranking CSV
            </button>
            <button type="button" className="button" onClick={() => void openText(jsonUrl, 'json')}>
              Graph JSON
            </button>
          </>
        ) : (
          <>
            <a className="button" href={csvUrl} download>
              Ranking CSV
            </a>
            <a className="button" href={jsonUrl} download>
              Graph JSON
            </a>
          </>
        )}
        <button type="button" className="button" onClick={onPng}>
          Image PNG
        </button>
      </div>
      {preview && <ExportPreview preview={preview} onClose={() => setPreview(null)} />}
    </section>
  )
}

/**
 * Without a server there is no file to link to, and embedded pages may block
 * downloads, so the demo shows the file first: it can be copied or saved.
 */
function ExportPreview({ preview, onClose }: { preview: Preview; onClose: () => void }) {
  const [message, setMessage] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function download() {
    if ('image' in preview) return save(preview.image, preview.name)
    const url = URL.createObjectURL(new Blob([preview.text], { type: preview.type }))
    save(url, preview.name)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copy() {
    if (!('text' in preview)) return
    try {
      await navigator.clipboard.writeText(preview.text)
      setMessage('Copied')
    } catch {
      // Clipboard API is not available everywhere; the older command usually is.
      area.current?.select()
      const copied = document.execCommand?.('copy') ?? false
      setMessage(copied ? 'Copied' : 'Text selected, copy it from the menu')
    }
  }

  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={preview.name}>
        <div className="panel__header">
          <h2 className="dialog__title">{preview.name}</h2>
          <button ref={closeButton} type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
        {'image' in preview ? (
          <img className="dialog__image" src={preview.image} alt="Current graph as an image" />
        ) : (
          <textarea ref={area} className="dialog__text" readOnly value={preview.text} aria-label="File contents" />
        )}
        <div className="button-row">
          {'text' in preview && (
            <button type="button" className="button button--primary" onClick={() => void copy()}>
              Copy
            </button>
          )}
          <button type="button" className="button" onClick={download}>
            Download
          </button>
          {'image' in preview && <span className="muted small">On a phone, press and hold the picture to save it.</span>}
          <span className="muted small" role="status">
            {message}
          </span>
        </div>
      </div>
    </div>
  )
}
