import { useToast } from '../components/Toast'

export function CopyButton({ text, label }: { text: string; label: string }) {
  const toast = useToast()
  const copy = () => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast(text))
  return <button type="button" className="btn btn-line btn-sm" onClick={copy}>{label}</button>
}
