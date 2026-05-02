import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { Session } from "../types.js";
import { PREDEFINED_TAGS, TAG_COLORS } from "../data/tags.js";
import { ACCENT, ACCENT_SOFT, HIGHLIGHT, MUTED, c } from "./theme.js";

interface TagPickerProps {
  session: Session;
  currentTags: string[];
  onToggle: (tag: string) => void;
  onClose: () => void;
}

export function TagPicker({ session, currentTags, onToggle, onClose }: TagPickerProps) {
  const [cursor, setCursor] = useState(0);
  const tags = PREDEFINED_TAGS as readonly string[];
  const total = tags.length;

  useInput((input, key) => {
    if (key.escape || input === "q") { onClose(); return; }
    if (input === "j" || key.downArrow) { setCursor((c) => Math.min(c + 1, total - 1)); return; }
    if (input === "k" || key.upArrow) { setCursor((c) => Math.max(c - 1, 0)); return; }
    if (input === " " || key.return) {
      const tag = tags[cursor];
      if (tag) onToggle(tag);
      return;
    }
    if (input === "#") { onClose(); return; }
  });

  const titleText = session.title || session.sessionId.slice(0, 16);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={c(ACCENT)}
      paddingX={2}
      paddingY={1}
      width={40}
    >
      <Text bold color={c(ACCENT_SOFT)}>
        # tag session
      </Text>
      <Text color={c(MUTED)} wrap="truncate-end">
        {titleText}
      </Text>
      <Text> </Text>
      {tags.map((tag, i) => {
        const active = currentTags.includes(tag);
        const selected = i === cursor;
        const tagColor = TAG_COLORS[tag] ?? HIGHLIGHT;
        const checkbox = active ? "[x]" : "[ ]";

        return (
          <Box key={tag}>
            <Text>
              <Text color={selected ? c(HIGHLIGHT) : c(MUTED)}>{selected ? "❯ " : "  "}</Text>
              <Text color={c(MUTED)}>{checkbox} </Text>
              <Text
                bold={active}
                color={active ? c(tagColor) : selected ? c(HIGHLIGHT) : c(MUTED)}
              >
                {tag}
              </Text>
            </Text>
          </Box>
        );
      })}
      <Text> </Text>
      <Text color={c(MUTED)}>space/enter toggle · esc close</Text>
    </Box>
  );
}
