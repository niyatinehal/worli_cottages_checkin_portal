/** +91 is assumed for a bare 10-digit number. Null if it can't be a phone number. */
export function cleanPhone(text: string): string | null {
  const digits = text.replace(/\D/g, '').replace(/^0+/, '')
  const full = !text.trim().startsWith('+') && digits.length === 10 ? `91${digits}` : digits
  return full.length >= 8 && full.length <= 15 ? `+${full}` : null
}
