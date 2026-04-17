import React from "react";
import { Box, Text } from "ink";
import { formatCost } from "./format.js";
import { ACCENT_SOFT, GOLD, HIGHLIGHT, MUTED, c } from "./theme.js";

export function StatusBar({
  totalCost,
  visibleCount,
  totalCount,
  flash,
}: {
  totalCost: number | null;
  visibleCount: number;
  totalCount: number;
  flash: string | null;
}) {
  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      paddingX={1}
      borderStyle="round"
      borderColor={c(MUTED)}
    >
      <Box>
        {flash ? (
          <Text color={c(HIGHLIGHT)}>{flash}</Text>
        ) : (
          <Text color={c(MUTED)}>
            <Text bold color={c(ACCENT_SOFT)}>?</Text> help{"  "}
            <Text bold color={c(ACCENT_SOFT)}>j/k</Text> nav{"  "}
            <Text bold color={c(ACCENT_SOFT)}>Enter</Text> open{"  "}
            <Text bold color={c(ACCENT_SOFT)}>/</Text> search{"  "}
            <Text bold color={c(ACCENT_SOFT)}>s</Text> sort{"  "}
            <Text bold color={c(ACCENT_SOFT)}>1</Text>/<Text bold color={c(ACCENT_SOFT)}>3</Text> period{"  "}
            <Text bold color={c(ACCENT_SOFT)}>t</Text> trends{"  "}
            <Text bold color={c(ACCENT_SOFT)}>v</Text> preview{"  "}
            <Text bold color={c(ACCENT_SOFT)}>L</Text> launcher{"  "}
            <Text bold color={c(ACCENT_SOFT)}>q</Text> quit
          </Text>
        )}
      </Box>
      <Box>
        <Text color={c(MUTED)}>
          {visibleCount !== totalCount
            ? `${visibleCount} / ${totalCount} sessions`
            : `${totalCount} sessions`}
          {totalCost !== null && (
            <>
              {"  "}
              <Text color={c(GOLD)}>{formatCost(totalCost)}</Text>
            </>
          )}
        </Text>
      </Box>
    </Box>
  );
}
