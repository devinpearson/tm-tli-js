import { describe, expect, test } from "bun:test";

import { generateCertificateCode, normalizeCertificateCode } from "./completions";

describe("generateCertificateCode", () => {
  test("has the TLI-XXXX-XXXX shape without confusable letters", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCertificateCode();
      expect(code).toMatch(/^TLI-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      expect(code.slice(4)).not.toMatch(/[ILOU]/);
    }
  });

  test("uses the random source it's given", () => {
    expect(generateCertificateCode(() => 0)).toBe("TLI-0000-0000");
    expect(generateCertificateCode((max) => max - 1)).toBe("TLI-ZZZZ-ZZZZ");
  });
});

describe("normalizeCertificateCode", () => {
  test("accepts what people actually type", () => {
    expect(normalizeCertificateCode("TLI-7K3M-Q9TB")).toBe("TLI-7K3M-Q9TB");
    expect(normalizeCertificateCode(" tli 7k3m q9tb ")).toBe("TLI-7K3M-Q9TB");
    expect(normalizeCertificateCode("7K3MQ9TB")).toBe("TLI-7K3M-Q9TB");
  });

  test("reads O as zero and I or L as one", () => {
    expect(normalizeCertificateCode("TLI-OOIL-0000")).toBe("TLI-0011-0000");
  });

  test("accepts the hex codes the backfill migration wrote", () => {
    expect(normalizeCertificateCode("TLI-A1F0-9BCE")).toBe("TLI-A1F0-9BCE");
  });

  test("rejects anything else", () => {
    expect(normalizeCertificateCode("")).toBeNull();
    expect(normalizeCertificateCode("TLI-7K3M")).toBeNull();
    expect(normalizeCertificateCode("TLI-7K3M-Q9TU")).toBeNull();
    expect(normalizeCertificateCode("'; drop table--")).toBeNull();
  });
});
