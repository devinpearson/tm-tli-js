import Markdown, { type Components } from "react-markdown";

import { isExternalHref, safeMarkdownHref, safeMarkdownImageSrc } from "@/lib/markdown";
import { cn } from "@/lib/utils";

/**
 * Typography for rendered Markdown, element by element (the project has no prose plugin), in
 * the site's own tokens.
 */
const components: Components = {
  h1: ({ node: _node, ...props }) => (
    <h2 className="mt-8 mb-3 text-2xl font-semibold tracking-tight first:mt-0" {...props} />
  ),
  h2: ({ node: _node, ...props }) => (
    <h3 className="mt-8 mb-3 text-xl font-semibold tracking-tight first:mt-0" {...props} />
  ),
  h3: ({ node: _node, ...props }) => (
    <h4 className="mt-6 mb-2 text-lg font-semibold first:mt-0" {...props} />
  ),
  h4: ({ node: _node, ...props }) => (
    <h5 className="mt-6 mb-2 font-semibold first:mt-0" {...props} />
  ),
  h5: ({ node: _node, ...props }) => <h6 className="mt-4 mb-2 font-semibold" {...props} />,
  h6: ({ node: _node, ...props }) => <h6 className="mt-4 mb-2 font-semibold" {...props} />,
  p: ({ node: _node, ...props }) => <p className="my-4 leading-7 first:mt-0" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="my-4 list-disc space-y-1 pl-6" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="my-4 list-decimal space-y-1 pl-6" {...props} />,
  li: ({ node: _node, ...props }) => <li className="leading-7" {...props} />,
  blockquote: ({ node: _node, ...props }) => (
    <blockquote
      className="my-4 border-l-4 border-primary/30 pl-4 text-muted-foreground"
      {...props}
    />
  ),
  hr: ({ node: _node, ...props }) => <hr className="my-8 border-border" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold" {...props} />,
  code: ({ node: _node, className, ...props }) => (
    <code
      className={cn("rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]", className)}
      {...props}
    />
  ),
  pre: ({ node: _node, ...props }) => (
    <pre
      className="my-4 overflow-x-auto rounded-lg bg-muted p-4 text-sm [&_code]:bg-transparent [&_code]:p-0"
      {...props}
    />
  ),
  table: ({ node: _node, ...props }) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...props} />
    </div>
  ),
  th: ({ node: _node, ...props }) => (
    <th className="border-b px-3 py-2 text-left font-semibold" {...props} />
  ),
  td: ({ node: _node, ...props }) => <td className="border-b px-3 py-2 align-top" {...props} />,
  a: ({ node: _node, href, children, ...props }) => {
    const safe = href ? safeMarkdownHref(href) : null;
    if (!safe) return <span>{children}</span>;
    const external = isExternalHref(safe);
    return (
      <a
        {...props}
        href={safe}
        className="font-medium text-primary underline underline-offset-4"
        {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
      >
        {children}
      </a>
    );
  },
  img: ({ node: _node, src, alt }) => {
    const safe = typeof src === "string" ? safeMarkdownImageSrc(src) : null;
    if (!safe) return null;
    return (
      // biome-ignore lint/performance/noImgElement: admin-supplied images of unknown size
      <img
        src={safe}
        alt={alt ?? ""}
        loading="lazy"
        className="my-4 h-auto max-w-full rounded-lg"
      />
    );
  },
};

/**
 * Markdown written by an admin, rendered safely: raw HTML is skipped (never parsed into
 * elements), and links and images go through src/lib/markdown.ts.
 */
export function MarkdownBody({ source, className }: { source: string; className?: string }) {
  return (
    <div className={cn("text-base text-foreground", className)}>
      <Markdown
        skipHtml
        components={components}
        urlTransform={(url, key) =>
          (key === "src" ? safeMarkdownImageSrc(url) : safeMarkdownHref(url)) ?? ""
        }
      >
        {source}
      </Markdown>
    </div>
  );
}
