// A tiny, safe renderer for the Markdown subset `html_to_markdown` (Rust) produces from Teams
// messages: **bold**, *italic*, [text](url) links, bullet and numbered lists, paragraphs. Never
// interprets raw HTML — only this one subset, so there is nothing here to sanitize against XSS.

import type { ReactNode } from "react";

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;

function inline(text: string, key: string, onLink?: (url: string) => void): ReactNode[] {
  return text
    .split(INLINE)
    .filter((part) => part !== "")
    .map((part, i) => {
      const k = `${key}-${i}`;
      if (part.startsWith("**") && part.endsWith("**")) return <strong key={k}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*") && part.endsWith("*")) return <em key={k}>{part.slice(1, -1)}</em>;
      const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (link) {
        const [, label, url] = link;
        return (
          <a
            key={k}
            href={url}
            onClick={(e) => {
              e.preventDefault();
              onLink?.(url);
            }}
            className="font-medium text-accent-soft-foreground hover:underline"
          >
            {label}
          </a>
        );
      }
      return <span key={k}>{part}</span>;
    });
}

function block(text: string, key: string, onLink?: (url: string) => void): ReactNode {
  const lines = text.split("\n");
  if (lines.every((l) => l.startsWith("- "))) {
    return (
      <ul key={key} className="list-disc space-y-0.5 pl-5">
        {lines.map((l, i) => (
          <li key={i}>{inline(l.slice(2), `${key}-${i}`, onLink)}</li>
        ))}
      </ul>
    );
  }
  if (lines.every((l) => /^\d+\.\s/.test(l))) {
    return (
      <ol key={key} className="list-decimal space-y-0.5 pl-5">
        {lines.map((l, i) => (
          <li key={i}>{inline(l.replace(/^\d+\.\s/, ""), `${key}-${i}`, onLink)}</li>
        ))}
      </ol>
    );
  }
  return (
    <p key={key}>
      {lines.flatMap((l, i) =>
        i === 0 ? inline(l, `${key}-0`, onLink) : [<br key={`${key}-br-${i}`} />, ...inline(l, `${key}-${i}`, onLink)],
      )}
    </p>
  );
}

export function renderMarkdown(text: string, onLink?: (url: string) => void): ReactNode {
  return text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b, i) => block(b, String(i), onLink));
}

/** A plain-text preview (markup stripped), for the folded state of a long post. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^[-*]\s+/gm, "")
    .replace(/^\d+\.\s+/gm, "")
    .replace(/\n+/g, " ")
    .trim();
}
