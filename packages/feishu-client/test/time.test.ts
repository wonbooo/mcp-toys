import { expect, test } from "bun:test";
import {
  formatTimestamp,
  parseInstant,
  toEpochMillis,
  toEpochSeconds,
  toRfc3339,
} from "../src/index.ts";

test("normalizes epoch seconds, milliseconds, and ISO strings", () => {
  expect(parseInstant(1760000000)).toBe(1760000000000);
  expect(parseInstant("1760000000000")).toBe(1760000000000);
  expect(parseInstant("2025-10-09T08:53:20Z")).toBe(1760000000000);

  expect(toEpochSeconds("2025-10-09T08:53:20Z")).toBe(1760000000);
  expect(toEpochMillis("1760000000")).toBe(1760000000000);
  expect(toRfc3339("2025-10-09T08:53:20Z")).toBe("2025-10-09T08:53:20.000Z");

  expect(formatTimestamp("1760000000")).toBe("2025-10-09T08:53:20.000Z");
  expect(formatTimestamp("1760000000000")).toBe("2025-10-09T08:53:20.000Z");
  expect(formatTimestamp(undefined)).toBeUndefined();
});
