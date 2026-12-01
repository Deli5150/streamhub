import { useEffect, useState } from 'react'
import { BugIcon, ExternalLinkIcon, ImageIcon, LightbulbIcon, MessageSquareIcon, XIcon } from 'lucide-react'
import { feedbackUrl, feedbackWhere, type FeedbackKind } from '@shared/feedback'
import { useUi } from '../store'
import { Button, Dialog, Switch } from './ui'

const FIELD =
  'w-full rounded-lg bg-control-subtle px-3 py-2 text-regular text-primary ring-1 ring-separator outline-none placeholder:text-tertiary focus:ring-2 focus:ring-accent'

/** Top-bar button that opens the Feedback dialog. */
export function FeedbackButton(): React.JSX.Element {
  return (
    <button
      type="button"
      title="Send feedback: report a bug or suggest a feature"
      onClick={() => useUi.getState().set({ feedback: true })}
      className="ui-icon-btn no-drag flex size-7 shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-control-subtle hover:text-primary"
    >
      <MessageSquareIcon className="size-4" strokeWidth={2.25} />
    </button>
  )
}

/** An image file as a PNG (what the clipboard takes), via a canvas. */
async function toPng(file: Blob): Promise<Blob> {
  if (file.type === 'image/png') return file
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not convert the image'))), 'image/png'))
}

/**
 * Report a bug or request a feature (laid out like Delta Notes'): written here, then finished on
 * GitHub, where the issue form opens with everything filled in (see shared/feedback.ts). Bug reports
 * can include the recent log. A link can't carry a picture, so an attached image (chosen, pasted or
 * dropped in) is copied when GitHub opens, ready to paste into the form.
 */
export function FeedbackDialog(): React.JSX.Element | null {
  const open = useUi((s) => s.feedback)
  const bigPicture = useUi((s) => s.bigPicture)
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [withLog, setWithLog] = useState(true)
  const [info, setInfo] = useState<{ version: string; steam: boolean; log: string } | null>(null)
  const [image, setImage] = useState<{ file: File; url: string } | null>(null)
  const close = (): void => useUi.getState().set({ feedback: false })
  const attach = (file: File | null | undefined): void => {
    if (!file || !file.type.startsWith('image/')) return
    setImage((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return { file, url: URL.createObjectURL(file) }
    })
  }
  const removeImage = (): void =>
    setImage((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return null
    })

  useEffect(() => {
    if (open) window.api.feedbackInfo().then(setInfo, () => setInfo(null))
  }, [open])

  if (!open) return null
  const ready = title.trim().length > 0 && text.trim().length > 0

  const send = async (): Promise<void> => {
    let copied = false
    if (image) {
      copied = await toPng(image.file)
        .then((png) => navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]))
        .then(
          () => true,
          () => false
        )
    }
    const url = feedbackUrl({
      kind,
      title,
      text,
      where: feedbackWhere(kind, window.api.platform, { bigPicture, steam: info?.steam }),
      version: info?.version ?? '',
      log: kind === 'bug' && withLog ? info?.log : undefined
    })
    void window.api.openExternal(url)
    close()
    setTitle('')
    setText('')
    removeImage()
    const paste = window.api.platform === 'darwin' ? '⌘V' : 'Ctrl+V'
    useUi.getState().showToast({
      text: image
        ? copied
          ? `Opened on GitHub. Your image is copied: click in the description and press ${paste}, then Create`
          : 'Opened on GitHub. Drag your image into the description there, then press Create'
        : 'Opened on GitHub — check it over and press Create to send it'
    })
  }

  return (
    <Dialog
      open
      onClose={close}
      width="w-[560px]"
      title="Send Feedback"
      description="Report a bug or request a feature. It opens on GitHub with everything filled in; check it over there and submit it (you'll need a free GitHub account)."
      footer={
        <>
          <Button variant="plain" onClick={close}>
            <XIcon className="size-3.5 text-secondary" />
            Cancel
          </Button>
          <Button variant="filled" onClick={() => void send()} disabled={!ready}>
            <ExternalLinkIcon className="size-3.5" />
            Continue on GitHub
          </Button>
        </>
      }
    >
      <div
        className="flex flex-col gap-3 pt-1 pb-2"
        onPaste={(e) => {
          const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
          if (file) {
            e.preventDefault()
            attach(file)
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          attach(Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/')))
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <KindButton icon={<BugIcon className="size-5" />} label="Report a Bug" active={kind === 'bug'} onClick={() => setKind('bug')} />
          <KindButton icon={<LightbulbIcon className="size-5" />} label="Request a Feature" active={kind === 'feature'} onClick={() => setKind('feature')} />
        </div>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === 'bug' ? 'What went wrong, in a few words' : 'Your idea, in a few words'}
          maxLength={120}
          className={FIELD}
        />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder={
            kind === 'bug' ? 'What did you do, what did you expect, and what happened instead?' : 'What should StreamHub do, and how would it help?'
          }
          className={`${FIELD} resize-none`}
        />
        {image ? (
          <div className="flex items-center gap-3 rounded-lg bg-control-subtle px-3 py-2 ring-1 ring-separator">
            <img src={image.url} alt="" className="size-12 shrink-0 rounded-md object-cover" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-strong text-primary">{image.file.name || 'Pasted image'}</span>
              <span className="text-small text-tertiary">Copied when GitHub opens, so you can paste it into the description there.</span>
            </div>
            <Button variant="plain" onClick={removeImage}>
              <XIcon className="size-3.5 text-secondary" />
              Remove
            </Button>
          </div>
        ) : (
          <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-control-subtle px-3 py-2.5 ring-1 ring-separator hover:bg-control">
            <ImageIcon className="size-4 text-accent" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-strong text-primary">Attach an image</span>
              <span className="text-small text-tertiary">A screenshot of the problem or a sketch of your idea. You can also paste or drop one here.</span>
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => attach(e.target.files?.[0])} />
          </label>
        )}
        {kind === 'bug' && (
          <label className="flex items-start gap-3 rounded-lg px-1">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-strong text-primary">Include the recent app log</span>
              <span className="text-small text-tertiary">
                Helps track the problem down. Sign-in tokens, emails and your user name are taken out, and you can read it on GitHub before sending.
              </span>
            </div>
            <Switch checked={withLog} onChange={setWithLog} label="Include the recent app log" />
          </label>
        )}
        <p className="text-small text-tertiary">
          StreamHub {info?.version ?? ''} · {feedbackWhere(kind, window.api.platform, { bigPicture, steam: info?.steam }).join(', ')}
        </p>
      </div>
    </Dialog>
  )
}

function KindButton({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick(): void }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col items-center gap-1.5 rounded-lg px-3 py-3 text-strong ring-1 transition-colors ${
        active ? 'bg-accent text-white ring-accent' : 'bg-control-subtle text-primary ring-separator hover:bg-control'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}
