import Link from "next/link";
import type { ImpactMessage } from "@/lib/completion-impact";
import { cn } from "@/lib/utils";

/** What a completion counted for (completionImpactMessage), with its link to My club or Profile. */
export function CompletionImpactNote({
  message,
  className,
}: {
  message: ImpactMessage | null;
  className?: string;
}) {
  if (!message) return null;
  return (
    <p className={cn("text-sm", className)}>
      {message.text}
      {message.link ? (
        <>
          {" "}
          <Link
            href={message.link.href}
            className="font-medium text-primary underline underline-offset-4"
          >
            {message.link.label}
          </Link>
        </>
      ) : null}
    </p>
  );
}
