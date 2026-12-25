import { Page } from './Page'
import { CONTACT, REFUND_DAYS } from './stay'

const sections: [string, string[]][] = [
  ['Booking and payment', [
    'Prices are in Indian rupees and cover the whole stay. You see the full amount, with any coupon taken off, before you pay.',
    'You pay in full to confirm your booking. If you pay online, you do it on a secure page run by Razorpay, and we never see or keep your card or bank details.',
    'When online payment is not available, we hold your dates for 24 hours and contact you to arrange payment. If we receive no payment in that time, we may release the dates.',
    'Your booking is confirmed once the payment goes through. If someone else has already taken your dates, we refund you in full.',
  ]],
  ['Cancellations and refunds', [
    `Cancel ${REFUND_DAYS} days or more before check-in for a full refund. After that, the booking can't be refunded.`,
    'Cancel from your booking page: the link you return to after paying. Refunds go back to the way you paid, usually within 5 to 7 working days.',
    'If we have to cancel your booking, we refund you in full.',
  ]],
  ['Your stay', [
    'Every adult must complete online check-in with a photo ID before arriving.',
    'The number of guests must not go over the number you booked for.',
    'Pets are welcome. There are security cameras on the outside of the property.',
  ]],
  ['Your details', [
    'We use your name, phone number and email only for your booking. If you pay online, Razorpay receives them to take your payment. Our hosting provider, Supabase, stores them in Mumbai.',
    "They're deleted 6 months after check-out, or after about a day if you don't finish paying. We keep the dates and amounts for our accounts.",
    'This site has no ads or trackers.',
  ]],
]

/** /terms: what Razorpay asks a business to publish, and what guests agree to when they book. */
export default function TermsPage() {
  return (
    <Page>
      <h1 className="s-h2">Terms, refunds and privacy</h1>
      {sections.map(([title, lines]) => (
        <section className="stack-sm s-terms" key={title} id={title.startsWith('Cancel') ? 'refunds' : undefined}>
          <h2 className="h2">{title}</h2>
          {lines.map((l) => <p key={l}>{l}</p>)}
        </section>
      ))}
      <section className="stack-sm s-terms" id="contact">
        <h2 className="h2">Contact</h2>
        <p>Worli Cottage, Worli Dairy, Sidlakona, Karnataka, India</p>
        {CONTACT.email && <p>Email: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></p>}
        {CONTACT.whatsapp && <p>Phone and WhatsApp: <a href={`https://wa.me/${CONTACT.whatsapp}`}>+{CONTACT.whatsapp}</a></p>}
      </section>
    </Page>
  )
}
