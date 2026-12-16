import React, {type ComponentProps, type ReactNode} from 'react';
import CodeBlock from '@theme/CodeBlock';
import CodeInline from '@theme/CodeInline';
import type {Props} from '@theme/MDXComponents/Code';
import PromptBlock from '../../components/PromptBlock';
import {extractPromptTitle, isPromptFenceClassName} from '../../knowledge/prompt-meta';

type CodeProps = Props & {metastring?: string};

function shouldBeInline(props: CodeProps) {
  return (
    typeof props.children !== 'undefined' &&
    React.Children.toArray(props.children).every(
      el => typeof el === 'string' && !el.includes('\n'),
    )
  );
}

export default function MDXCode(props: CodeProps): ReactNode {
  if (isPromptFenceClassName(props.className)) {
    const parts = React.Children.toArray(props.children);
    if (parts.length > 0 && parts.every((el): el is string => typeof el === 'string')) {
      const text = parts.join('').replace(/\n$/, '');
      return <PromptBlock text={text} title={extractPromptTitle(props)} />;
    }
  }
  return shouldBeInline(props) ? (
    <CodeInline {...props} />
  ) : (
    <CodeBlock {...(props as ComponentProps<typeof CodeBlock>)} />
  );
}
