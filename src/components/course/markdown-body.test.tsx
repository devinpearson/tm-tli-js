import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { safeMarkdownHref, safeMarkdownImageSrc } from "@/lib/markdown";

import { MarkdownBody } from "./markdown-body";

const render = (source: string) => renderToStaticMarkup(<MarkdownBody source={source} />);

describe("MarkdownBody", () => {
  test("renders Markdown with the site's typography", () => {
    const html = render("# Title\n\nSome **bold** text.\n\n- one\n- two");
    expect(html).toContain("<h2");
    expect(html).toContain("<strong");
    expect(html).toContain("<ul");
  });

  test("raw HTML is never rendered as elements", () => {
    const html = render(
      'Hello <script>alert("x")</script> <img src=x onerror="alert(1)"> <iframe src="https://evil.example"></iframe>',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<iframe");
    expect(html).not.toMatch(/<img/);
  });

  test("javascript: and data: links lose their link", () => {
    const html = render(
      "[click](javascript:alert(1)) [data](data:text/html;base64,PHNjcmlwdD4=) [vb](  JAVASCRIPT:alert(1))",
    );
    expect(html).not.toMatch(/href=/);
    expect(html.toLowerCase()).not.toContain("javascript:");
    expect(html).toContain("click");
  });

  test("safe links work; external ones open in a new tab without access to this page", () => {
    const html = render("[site](/courses) [ext](https://example.com) [mail](mailto:a@b.co)");
    expect(html).toContain('href="/courses"');
    expect(html).toMatch(/href="https:\/\/example.com" [^>]*target="_blank"/);
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('href="mailto:a@b.co"');
  });

  test("images only from this site or https", () => {
    expect(render("![a](/uploads/x.png)")).toContain('src="/uploads/x.png"');
    expect(render("![a](https://cdn.example/x.png)")).toContain('src="https://cdn.example/x.png"');
    expect(render("![a](http://insecure.example/x.png)")).not.toContain("<img");
    expect(render("![a](javascript:alert(1))")).not.toContain("<img");
    expect(render("![a](//evil.example/x.png)")).not.toContain("<img");
  });
});

describe("Markdown URL rules", () => {
  test("links", () => {
    expect(safeMarkdownHref("#section")).toBe("#section");
    expect(safeMarkdownHref("/a")).toBe("/a");
    expect(safeMarkdownHref("//evil.example")).toBeNull();
    expect(safeMarkdownHref("http://plain.example")).toBeNull();
    expect(safeMarkdownHref("vbscript:x")).toBeNull();
    expect(safeMarkdownHref("relative/path")).toBeNull();
  });

  test("images", () => {
    expect(safeMarkdownImageSrc("data:image/png;base64,AAAA")).toBeNull();
    expect(safeMarkdownImageSrc("https://x.example/a.png")).toBe("https://x.example/a.png");
  });
});
