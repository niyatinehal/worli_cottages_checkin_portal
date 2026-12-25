import { Gift } from './Gift'
import { Page } from './Page'
import { codeInLink, HOME_PATH, useMounted } from './stay'

/** /offer, the page hosts share with a code in the link: /offer?code=... The code starts under a scratch card. */
export default function OfferPage() {
  // The link's code isn't known when this page is written into HTML at build time.
  const code = useMounted() ? codeInLink() : ''
  return (
    <Page>
      <div className="s-head">
        <p className="eyebrow">Coupon</p>
        <h1 className="s-h2">{code ? "You've got a coupon" : 'Use your coupon'}</h1>
        <p className="lede">{code
          ? 'Scratch the card to reveal your code, then choose your dates at Worli Cottage.'
          : 'Choose your dates, then enter your code to see your new price before you pay.'}</p>
      </div>
      {code
        ? <Gift heading="h2" code={code} href={`${HOME_PATH}?code=${encodeURIComponent(code)}#dates`} />
        : <div><a className="btn btn-primary" href={`${HOME_PATH}#dates`}>Choose your dates</a></div>}
    </Page>
  )
}
