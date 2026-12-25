import type { ReactNode } from 'react'
import { HOME_PATH } from './stay'
import './site.css'

/** The frame of the smaller pages: coupon, booking and terms. */
export const Page = ({ children }: { children: ReactNode }) => (
  <div className="site s-offer-page">
    <header className="s-top wrap"><a className="s-brand" href={HOME_PATH}>Worli Cottage</a></header>
    <main className="wrap s-section">{children}</main>
    <footer className="s-foot wrap"><span>© Worli Cottage, Sidlakona</span><a href="/terms">Terms, refunds and privacy</a></footer>
  </div>
)
