import React from "react";
import { Text } from "ink";
import type { Row } from "./session-list.js";
import { shortProjectName } from "./format.js";
import { MUTED, ACCENT_SOFT, c } from "./theme.js";

const SEP = " > ";
const MAX_TITLE_LEN = 40;

function truncateTitle(title: string): string {
  if (title.length <= MAX_TITLE_LEN) return title;
  return title.slice(0, MAX_TITLE_LEN - 1) + "…";
}

interface BreadcrumbProps {
  selectedRow: Row | null;
}

export function Breadcrumb({ selectedRow }: BreadcrumbProps): React.ReactElement | null {
  if (!selectedRow) return null;

  const parts: string[] = [];

  if (selectedRow.kind === "project") {
    parts.push(shortProjectName(selectedRow.project.originalPath));
  } else if (selectedRow.kind === "session") {
    parts.push(shortProjectName(selectedRow.project.originalPath));
    if (selectedRow.session.gitBranch) {
      parts.push(selectedRow.session.gitBranch);
    }
    parts.push(truncateTitle(selectedRow.session.title));
  } else if (selectedRow.kind === "divider") {
    parts.push(shortProjectName(selectedRow.project.originalPath));
    parts.push(selectedRow.label);
  }

  if (parts.length === 0) return null;

  return (
    <Text>
      {"  "}
      {parts.map((part, i) => (
        <Text key={i}>
          {i > 0 && <Text color={c(MUTED)}>{SEP}</Text>}
          <Text color={c(ACCENT_SOFT)}>{part}</Text>
        </Text>
      ))}
    </Text>
  );
}
