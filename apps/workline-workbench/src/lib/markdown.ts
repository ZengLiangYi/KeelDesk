/**
 * Safe structured Markdown parser and inline tokenizer for Workline pinned docs.
 * Renders exclusively into React JSX nodes — zero HTML injection or dangerouslySetInnerHTML.
 */

export type MarkdownInlineToken =
  | { type: "text"; text: string }
  | { type: "code"; code: string }
  | { type: "bold"; children: MarkdownInlineToken[] }
  | { type: "italic"; children: MarkdownInlineToken[] }
  | { type: "strike"; children: MarkdownInlineToken[] }
  | { type: "link"; label: MarkdownInlineToken[]; href: string };

export interface MarkdownListItem {
  text: string;
  checked: boolean | null;
}

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "unordered_list"; items: MarkdownListItem[] }
  | { type: "ordered_list"; items: MarkdownListItem[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "code_block"; language: string; code: string }
  | { type: "hr" };

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * Validates a URL so only safe external schemes (`http:`, `https:`, `mailto:`)
 * are rendered as clickable links. Blocks `javascript:`, `data:`, `vbscript:`, etc.
 */
export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (SAFE_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const INLINE_PATTERN =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*/g;

export function tokenizeInlineMarkdown(
  input: string,
  depth = 0,
): MarkdownInlineToken[] {
  if (!input || depth > 3) {
    return input ? [{ type: "text", text: input }] : [];
  }

  const tokens: MarkdownInlineToken[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(INLINE_PATTERN)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      tokens.push({
        type: "text",
        text: input.slice(lastIndex, matchIndex),
      });
    }

    const [
      fullMatch,
      inlineCode,
      linkLabel,
      linkUrl,
      boldContent,
      strikeContent,
      italicContent,
    ] = match;

    if (inlineCode !== undefined) {
      tokens.push({ type: "code", code: inlineCode });
    } else if (linkLabel !== undefined && linkUrl !== undefined) {
      const safeHref = sanitizeMarkdownUrl(linkUrl);
      if (safeHref) {
        tokens.push({
          type: "link",
          label: tokenizeInlineMarkdown(linkLabel, depth + 1),
          href: safeHref,
        });
      } else {
        tokens.push({ type: "text", text: fullMatch });
      }
    } else if (boldContent !== undefined) {
      tokens.push({
        type: "bold",
        children: tokenizeInlineMarkdown(boldContent, depth + 1),
      });
    } else if (strikeContent !== undefined) {
      tokens.push({
        type: "strike",
        children: tokenizeInlineMarkdown(strikeContent, depth + 1),
      });
    } else if (italicContent !== undefined) {
      tokens.push({
        type: "italic",
        children: tokenizeInlineMarkdown(italicContent, depth + 1),
      });
    } else {
      tokens.push({ type: "text", text: fullMatch });
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  if (lastIndex < input.length) {
    tokens.push({
      type: "text",
      text: input.slice(lastIndex),
    });
  }

  return tokens;
}

function parseCheckboxPrefix(rawItem: string): MarkdownListItem {
  const checkboxMatch = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
  if (checkboxMatch) {
    return {
      checked: checkboxMatch[1].toLowerCase() === "x",
      text: checkboxMatch[2],
    };
  }
  return {
    checked: null,
    text: rawItem,
  };
}

export function parseSafeMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block: ```lang
    const fenceMatch = /^```([\w+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        i += 1; // skip closing ```
      }
      blocks.push({
        type: "code_block",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Horizontal rule: ---, ***, ___
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading: # .. ####
    const headingMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length)) as
        | 1
        | 2
        | 3
        | 4;
      blocks.push({
        type: "heading",
        level,
        text: headingMatch[2],
      });
      i += 1;
      continue;
    }

    // Blockquote: > ...
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        lines: quoteLines,
      });
      continue;
    }

    // Unordered list: - / * / +
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^[-*+]\s+/, "");
        items.push(parseCheckboxPrefix(content));
        i += 1;
      }
      blocks.push({
        type: "unordered_list",
        items,
      });
      continue;
    }

    // Ordered list: 1. ...
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^\d+\.\s+/, "");
        items.push(parseCheckboxPrefix(content));
        i += 1;
      }
      blocks.push({
        type: "ordered_list",
        items,
      });
      continue;
    }

    // Paragraph: collect contiguous regular text lines
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const candidate = lines[i].trim();
      if (
        candidate.length === 0 ||
        /^```/.test(candidate) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(candidate) ||
        /^#{1,4}\s+/.test(candidate) ||
        /^>\s?/.test(candidate) ||
        /^[-*+]\s+/.test(candidate) ||
        /^\d+\.\s+/.test(candidate)
      ) {
        break;
      }
      paragraphLines.push(lines[i]);
      i += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        lines: paragraphLines,
      });
    }
  }

  return blocks;
}
