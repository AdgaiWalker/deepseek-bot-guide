import Link from '@docusaurus/Link';
import {translate} from '@docusaurus/Translate';
import FooterCopyright from '@theme-original/Footer/Copyright';
import type {Props} from '@theme/Footer/Copyright';
import {openPreferences} from '../../../components/Preferences';

export default function FooterCopyrightWrapper(props: Props) {
  return (
    <div className="footer__meta">
      <FooterCopyright {...props} />
      <span className="footer__sep-static" aria-hidden="true">·</span>
      <a
        href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
        target="_blank"
        rel="license noopener noreferrer">
        CC BY-NC-SA 4.0
      </a>
      <span className="footer__sep-static" aria-hidden="true">·</span>
      <Link to="/about#license">
        {translate({id: 'footer.commercialGrant', message: '免费商业授权'})}
      </Link>
      <span className="footer__sep" aria-hidden="true">·</span>
      <button
        type="button"
        className="footer__preferences"
        aria-haspopup="dialog"
        onClick={e => openPreferences(e.currentTarget)}>
        {translate({message: '偏好与本地记录'})}
      </button>
    </div>
  );
}
