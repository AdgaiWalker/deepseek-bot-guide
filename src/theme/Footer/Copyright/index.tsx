import {translate} from '@docusaurus/Translate';
import FooterCopyright from '@theme-original/Footer/Copyright';
import type {Props} from '@theme/Footer/Copyright';
import {openPreferences} from '../../../components/Preferences';

export default function FooterCopyrightWrapper(props: Props) {
  return (
    <div className="footer__meta">
      <FooterCopyright {...props} />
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
