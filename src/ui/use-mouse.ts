import { useEffect, useState } from "react";
import { useStdin } from "ink";

export interface MouseEvent {
  x: number;
  y: number;
  type: "press" | "release" | "wheel-up" | "wheel-down";
}

export function useMouse(): MouseEvent | null {
  const { stdin, setRawMode } = useStdin();
  const [event, setEvent] = useState<MouseEvent | null>(null);

  useEffect(() => {
    // Enable SGR extended mouse mode
    process.stdout.write("\x1b[?1000h\x1b[?1006h");

    const handler = (data: Buffer) => {
      const str = data.toString();
      // SGR mouse: \x1b[<btn;col;row;M (press) or \x1b[<btn;col;row;m (release)
      const match = str.match(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/);
      if (!match) return;
      const btn = parseInt(match[1]!, 10);
      const x = parseInt(match[2]!, 10);
      const y = parseInt(match[3]!, 10);
      const isRelease = match[4] === "m";

      if (btn === 64) { setEvent({ x, y, type: "wheel-up" }); return; }
      if (btn === 65) { setEvent({ x, y, type: "wheel-down" }); return; }
      if (isRelease) { setEvent({ x, y, type: "release" }); return; }
      setEvent({ x, y, type: "press" });
    };

    stdin.on("data", handler);
    return () => {
      stdin.off("data", handler);
      process.stdout.write("\x1b[?1000l\x1b[?1006l");
    };
  }, [stdin]);

  return event;
}
