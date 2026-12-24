import { useToast } from '../components/Toast'

export function CopyButton({ text, label, onCopied }: { text: string; label: string; onCopied?: () => void }) {
  const toast = useToast()
  const copy = () => navigator.clipboard.writeText(text).then(() => { toast('Copied'); onCopied?.() }, () => toast(text))
  return <button type="button" className="btn btn-line btn-sm" onClick={copy}>{label}</button>
}
