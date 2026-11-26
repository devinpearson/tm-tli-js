import { describe, expect, test } from "bun:test";

import { CSV_BOM, csvCell, csvDocument, csvFilename, csvRow, csvStream } from "./csv";

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  // Decoded with ignoreBOM so the test can see the byte order mark.
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

describe("csvCell", () => {
  test("quotes every cell and doubles quotes", () => {
    expect(csvCell("plain")).toBe('"plain"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a,b\nc")).toBe('"a,b\nc"');
    expect(csvCell(4)).toBe('"4"');
    expect(csvCell(0)).toBe('"0"');
    expect(csvCell(true)).toBe('"true"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
    expect(csvCell("")).toBe('""');
  });

  test("dates are written as ISO timestamps", () => {
    expect(csvCell(new Date("2026-11-26T10:00:00Z"))).toBe('"2026-11-26T10:00:00.000Z"');
  });

  test("neutralises values a spreadsheet would run as a formula", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe('"\'=HYPERLINK(1)"');
    expect(csvCell("+27 82 000 0000")).toBe('"\'+27 82 000 0000"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
    expect(csvCell("\tx")).toBe('"\'\tx"');
    expect(csvCell("\rx")).toBe('"\'\rx"');
    expect(csvCell('=cmd|"/c calc"')).toBe('"\'=cmd|""/c calc"""');
    // Only the first character matters.
    expect(csvCell("a=b")).toBe('"a=b"');
    expect(csvCell(" =1")).toBe('" =1"');
  });

  test("negative numbers are neutralised too", () => {
    expect(csvCell(-5)).toBe('"\'-5"');
  });
});

describe("csv documents", () => {
  test("csvRow joins quoted cells", () => {
    expect(csvRow(["a", 1, null])).toBe('"a","1",""');
  });

  test("csvDocument starts with a BOM and ends every line with CRLF", () => {
    const text = csvDocument(["Name", "Club"], [["Ana", "=1"]]);
    expect(text.startsWith(CSV_BOM)).toBe(true);
    expect(text).toBe(`${CSV_BOM}"Name","Club"\r\n"Ana","'=1"\r\n`);
  });

  test("csvStream writes the header, then each batch, and pulls batches lazily", async () => {
    const fetched: number[] = [];
    async function* batches() {
      for (const batch of [0, 1, 2]) {
        fetched.push(batch);
        yield batch === 1 ? [] : [[`row ${batch}`, batch]];
      }
    }
    const stream = csvStream(["Name", "N"], batches());
    expect(fetched).toEqual([]);
    const text = await readAll(stream);
    expect(fetched).toEqual([0, 1, 2]);
    expect(text).toBe(`${CSV_BOM}"Name","N"\r\n"row 0","0"\r\n"row 2","2"\r\n`);
  });

  test("csvStream reports a failing batch as a stream error", async () => {
    async function* batches(): AsyncGenerator<string[][]> {
      yield [["ok"]];
      throw new Error("database went away");
    }
    await expect(readAll(csvStream(["A"], batches()))).rejects.toThrow("database went away");
  });

  test("csvFilename keeps letters, digits and dashes", () => {
    expect(csvFilename("tli", "Round 1: 2026/27")).toBe("tli-Round-1-2026-27.csv");
    expect(csvFilename("")).toBe("export.csv");
  });
});
