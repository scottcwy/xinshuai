import { Fragment, type ReactNode } from 'react';

import { sanitizeAssignmentDoc } from '@/components/assignment-doc-editor';

type DocMark = { type: string; attrs?: Record<string, unknown> };
type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: DocMark[];
  content?: DocNode[];
  text?: string;
};

function renderMarks(content: ReactNode, marks: DocMark[] = []) {
  return marks.reduce<ReactNode>((current, mark, index) => {
    if (mark.type === 'bold') return <strong key={index}>{current}</strong>;
    if (mark.type === 'italic') return <em key={index}>{current}</em>;
    if (mark.type === 'strike') return <s key={index}>{current}</s>;
    if (mark.type === 'code') return <code key={index}>{current}</code>;
    if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
      return (
        <a
          key={index}
          href={mark.attrs.href}
          target="_blank"
          rel="noreferrer noopener"
        >
          {current}
        </a>
      );
    }
    return current;
  }, content);
}

function renderNode(node: DocNode, key: string): ReactNode {
  if (node.type === 'text') {
    return (
      <Fragment key={key}>{renderMarks(node.text || '', node.marks)}</Fragment>
    );
  }
  if (node.type === 'hardBreak') return <br key={key} />;
  const children = (node.content || []).map((child, index) =>
    renderNode(child, `${key}.${index}`)
  );
  if (node.type === 'paragraph') return <p key={key}>{children}</p>;
  if (node.type === 'heading') {
    const level = Number(node.attrs?.level);
    if (level === 1) return <h1 key={key}>{children}</h1>;
    if (level === 2) return <h2 key={key}>{children}</h2>;
    if (level === 3) return <h3 key={key}>{children}</h3>;
    if (level === 4) return <h4 key={key}>{children}</h4>;
    if (level === 5) return <h5 key={key}>{children}</h5>;
    return <h6 key={key}>{children}</h6>;
  }
  if (node.type === 'bulletList') return <ul key={key}>{children}</ul>;
  if (node.type === 'orderedList') {
    const start = Number(node.attrs?.start);
    return (
      <ol key={key} start={Number.isInteger(start) ? start : undefined}>
        {children}
      </ol>
    );
  }
  if (node.type === 'listItem') return <li key={key}>{children}</li>;
  if (node.type === 'blockquote') {
    return <blockquote key={key}>{children}</blockquote>;
  }
  if (node.type === 'codeBlock') {
    return (
      <pre key={key}>
        <code>{children}</code>
      </pre>
    );
  }
  return <Fragment key={key}>{children}</Fragment>;
}

export function RestrictedDoc({
  doc,
  allowStrike = true,
  className = '',
}: {
  doc: unknown;
  allowStrike?: boolean;
  className?: string;
}) {
  const safeDoc = sanitizeAssignmentDoc(doc, { allowStrike }) as DocNode;
  return (
    <div className={`prose prose-invert max-w-none ${className}`}>
      {(safeDoc.content || []).map((node, index) =>
        renderNode(node, String(index))
      )}
    </div>
  );
}
