// Pulls a meaningful title from a session's raw first prompt + Claude-generated
// summary. Strips XML noise, detects common pastes (slash commands, SHAs, docs,
// code blocks), and falls back to first-sentence prose.

export type TitleKind =
  | "summary"        // Claude Code's generated summary (best signal)
  | "user"           // Manually-named via local override
  | "slash-command"  // <command-message>foo</command-message>
  | "doc"            // # markdown heading
  | "commit"         // 7-40 char hex blob
  | "paste"          // ```code block```
  | "prose"          // free-form text
  | "empty";         // nothing usable

export interface ExtractedTitle {
  title: string;
  kind: TitleKind;
  subtitle?: string; // dim trailing text (e.g. prose after a slash command)
}

const SHA_RE = /^[0-9a-f]{7,40}$/i;

function stripXmlNoise(text: string): string {
  // First remove well-formed (open + close) blocks
  let result = text
    .replace(/<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi, "")
    .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/gi, "")
    .replace(/<local-command-stderr>[\s\S]*?<\/local-command-stderr>/gi, "")
    .replace(/<command-args>[\s\S]*?<\/command-args>/gi, "")
    .replace(/<command-name>[\s\S]*?<\/command-name>/gi, "")
    .replace(/<command-message>[\s\S]*?<\/command-message>/gi, "")
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, "");

  // The Claude Code index truncates firstPrompt to ~250 chars, which can leave
  // open tags with no closer. Strip from the open tag to end of string in that case.
  for (const tag of [
    "local-command-caveat",
    "local-command-stdout",
    "local-command-stderr",
    "system-reminder",
    "command-args",
    "command-name",
    "command-message",
  ]) {
    result = result.replace(new RegExp(`<${tag}>[\\s\\S]*$`, "i"), "");
  }

  return result.trim();
}

function extractSlashCommand(text: string): string | null {
  // <command-name> usually contains the leading slash
  const nameMatch = text.match(/<command-name>([^<]+)<\/command-name>/i);
  if (nameMatch && nameMatch[1]) return nameMatch[1].trim();
  // <command-message> may not have the slash
  const msgMatch = text.match(/<command-message>([^<]+)<\/command-message>/i);
  if (msgMatch && msgMatch[1]) return msgMatch[1].trim();
  return null;
}

function extractMarkdownHeading(text: string): string | null {
  const m = text.match(/^#+\s+(.+?)(?:\n|$)/);
  return m && m[1] ? m[1].trim() : null;
}

function extractCodeBlock(
  text: string,
): { lang: string; lines: number } | null {
  const m = text.match(/^```(\w*)\n([\s\S]+?)\n```/);
  if (!m) return null;
  const lang = (m[1] || "code").trim();
  const lines = (m[2] || "").split("\n").length;
  return { lang, lines };
}

function firstSentence(text: string, maxLen = 120): string {
  const clean = text.replace(/\s+/g, " ").trim();
  // Cut at sentence terminator if reasonable length
  const sentMatch = clean.match(/^[^.?!\n]{4,}?[.?!](?:\s|$)/);
  if (sentMatch) return sentMatch[0].trim().replace(/[.?!]+$/, "");
  // Otherwise truncate to maxLen
  if (clean.length > maxLen) return clean.slice(0, maxLen - 1) + "…";
  return clean;
}

export function extractTitle(
  firstPrompt: string,
  summary: string,
): ExtractedTitle {
  // 1. Claude Code's summary trumps everything — but Claude itself sometimes
  // stores XML-noisy text in there, so still strip and validate.
  const cleanSummary = summary ? stripXmlNoise(summary) : "";
  if (cleanSummary.length > 3 && !cleanSummary.toLowerCase().startsWith("prompt is too long")) {
    return { title: cleanSummary, kind: "summary" };
  }

  const raw = (firstPrompt || "").trim();
  if (!raw) return { title: "(empty)", kind: "empty" };

  // Detect "Prompt is too long" placeholder from Claude Code's index
  if (raw.toLowerCase().startsWith("prompt is too long")) {
    return { title: "(long prompt)", kind: "prose" };
  }

  // 2. SHA-only paste (commit hash, no other context)
  if (SHA_RE.test(raw)) {
    return { title: `commit ${raw.slice(0, 8)}`, kind: "commit" };
  }

  // 3. Slash command — capture the command name and any prose that follows
  const cmd = extractSlashCommand(raw);
  if (cmd) {
    const normalized = cmd.startsWith("/") ? cmd : `/${cmd}`;
    const prose = stripXmlNoise(raw);
    return {
      title: normalized,
      kind: "slash-command",
      subtitle: prose ? firstSentence(prose, 80) : undefined,
    };
  }

  // 4. Strip XML noise then re-evaluate
  const stripped = stripXmlNoise(raw);
  if (!stripped) return { title: "(no prompt)", kind: "empty" };

  // 5. Markdown document paste
  const heading = extractMarkdownHeading(stripped);
  if (heading) {
    return { title: `doc: ${heading}`, kind: "doc" };
  }

  // 6. Code block paste
  const code = extractCodeBlock(stripped);
  if (code) {
    return {
      title: `code: ${code.lang} (${code.lines} lines)`,
      kind: "paste",
    };
  }

  // 7. Plain prose — first sentence
  return { title: firstSentence(stripped), kind: "prose" };
}
