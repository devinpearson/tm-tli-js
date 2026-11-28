import Link from "next/link";

import { formatCompletionDate } from "@/lib/completion-impact";
import { clubLabel } from "@/lib/user-admin";
import {
  DUPLICATE_REASON_LABELS,
  type LikelyDuplicate,
  mergeHref,
  type SharedOffice,
} from "@/lib/user-checks";

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function userHref(id: string) {
  return `/admin/users/${encodeURIComponent(id)}`;
}

/**
 * Above the users list (backlog 7.8): accounts that look like one person registered twice, with a
 * link to merge them, and clubs where two people hold the same office, with links to fix the
 * role on each person's page. Nothing shows when there's nothing to check.
 */
export function UserChecksPanel({
  duplicates,
  sharedOffices,
}: {
  duplicates: LikelyDuplicate[];
  sharedOffices: SharedOffice[];
}) {
  if (duplicates.length === 0 && sharedOffices.length === 0) return null;
  const summary = [
    duplicates.length ? plural(duplicates.length, "possible duplicate account pair") : "",
    sharedOffices.length ? `${plural(sharedOffices.length, "club office")} held by two people` : "",
  ].filter(Boolean);

  return (
    <details className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
      <summary className="cursor-pointer font-medium">To check: {summary.join(" · ")}</summary>
      <div className="mt-4 space-y-5">
        {duplicates.length > 0 ? (
          <section className="space-y-2" aria-labelledby="checks-duplicates">
            <h3 id="checks-duplicates" className="font-medium">
              Possibly the same person
            </h3>
            <p className="text-muted-foreground">
              Merging keeps the first account and moves the other's progress, completions and
              certificates into it. Check they really are one person first.
            </p>
            <ul className="space-y-2">
              {duplicates.map((pair) => (
                <li
                  key={`${pair.keep.id}:${pair.duplicate.id}`}
                  className="flex flex-col gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1 break-words">
                    <p>
                      <Link href={userHref(pair.keep.id)} className="font-medium text-primary">
                        {pair.keep.name}
                      </Link>{" "}
                      (#{pair.keep.memberNumber}) and{" "}
                      <Link href={userHref(pair.duplicate.id)} className="font-medium text-primary">
                        {pair.duplicate.name}
                      </Link>{" "}
                      (#{pair.duplicate.memberNumber})
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {pair.reasons.map((reason) => DUPLICATE_REASON_LABELS[reason]).join(" · ")}
                      {clubLabel(pair.keep) ? ` · ${clubLabel(pair.keep)}` : ""}
                    </p>
                  </div>
                  <Link
                    href={mergeHref(pair)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border px-3 font-medium hover:bg-muted"
                    aria-label={`Review merging ${pair.duplicate.name} into ${pair.keep.name}`}
                  >
                    Review merge
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {sharedOffices.length > 0 ? (
          <section className="space-y-2" aria-labelledby="checks-offices">
            <h3 id="checks-offices" className="font-medium">
              Two people in one office
            </h3>
            <p className="text-muted-foreground">
              Usually one of them held it before the elections. Open the person whose role is out of
              date and correct it on their page; their training history stays.
            </p>
            <ul className="space-y-2">
              {sharedOffices.map((office) => (
                <li
                  key={`${office.clubNumber}:${office.role}`}
                  className="space-y-1 rounded-lg border bg-background p-3"
                >
                  <p className="font-medium break-words">
                    {office.role} of {clubLabel(office) ?? `Club #${office.clubNumber}`}
                  </p>
                  <p className="text-muted-foreground break-words">
                    {office.holders.map((holder, index) => (
                      <span key={holder.id}>
                        {index > 0 ? ", " : null}
                        <Link href={userHref(holder.id)} className="text-primary">
                          {holder.name}
                        </Link>{" "}
                        (registered {formatCompletionDate(holder.createdAt)})
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </details>
  );
}
