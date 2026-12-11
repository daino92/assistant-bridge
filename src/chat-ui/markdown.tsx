import Markdown, { type Components } from 'react-markdown';

// Model output is untrusted: raw HTML and images are dropped, links open in a new tab.
const COMPONENTS: Components = {
  img: () => null,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
};

/** Renders an assistant message as Markdown, without raw HTML or images. */
export const MessageMarkdown = ({ content }: { content: string }) => (
  <Markdown skipHtml components={COMPONENTS}>
    {content}
  </Markdown>
);
