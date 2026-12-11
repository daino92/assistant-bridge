import Markdown, { type Components, type Options } from 'react-markdown';

/** Markdown settings for assistant messages, passed to react-markdown. */
export interface ChatMarkdownOptions {
  /** Element overrides; they replace the defaults below for the same tag. */
  components?: Components;
  remarkPlugins?: Options['remarkPlugins'];
  rehypePlugins?: Options['rehypePlugins'];
}

/** Renders an assistant message as Markdown, without raw HTML or images. */
export const MessageMarkdown = ({
  content,
  options,
  newTabLabel,
}: {
  content: string;
  options?: ChatMarkdownOptions;
  /** Screen-reader note after links, which open in a new tab. */
  newTabLabel?: string;
}) => {
  // Model output is untrusted: raw HTML and images are dropped, links open in a new tab.
  const components: Components = {
    img: () => null,
    a: ({ href, children }) => (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {children}
        {newTabLabel && <span className="ab-sr-only"> {newTabLabel}</span>}
      </a>
    ),
    ...options?.components,
  };

  return (
    <Markdown
      skipHtml
      components={components}
      remarkPlugins={options?.remarkPlugins}
      rehypePlugins={options?.rehypePlugins}
    >
      {content}
    </Markdown>
  );
};
