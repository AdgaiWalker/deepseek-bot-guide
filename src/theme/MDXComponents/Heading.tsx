import {useDoc} from '@docusaurus/plugin-content-docs/client';
import Heading from '@theme/Heading';
import type {Props} from '@theme/MDXComponents/Heading';
import CopyPage from '../../components/CopyPage';

// Markdown pages use the default title. MDX pages already provide CopyPage.
function ArticleTitle(props: Props) {
  const {frontMatter} = useDoc();
  const heading = <Heading {...props} />;
  return frontMatter.hide_title ? heading : <CopyPage>{heading}</CopyPage>;
}

export default function MdxHeading(props: Props) {
  return props.as === 'h1' ? <ArticleTitle {...props} /> : <Heading {...props} />;
}
