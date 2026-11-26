import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicVerification } from "@/lib/certificates";
import { normalizeCertificateCode } from "@/lib/completions";

export default async function VerifyCodePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = normalizeCertificateCode(raw);
  if (code && code !== raw) redirect(`/verify/${code}`);

  // A malformed code (code === null) runs the same lookup as an unknown one and gets the same 404.
  const result = await getPublicVerification(code);
  if (!result) notFound();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <CircleCheck className="size-6 text-green-600" aria-hidden />
          Valid certificate
        </CardTitle>
        <CardDescription>
          <span className="font-mono">{code}</span> was issued by the Toastmasters Leadership
          Institute.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <dt className="text-sm text-muted-foreground">Awarded to</dt>
          <dd className="font-medium">{result.name}</dd>
          <dt className="text-sm text-muted-foreground">Course</dt>
          <dd className="font-medium">{result.courseTitle}</dd>
          <dt className="text-sm text-muted-foreground">Completed</dt>
          <dd className="font-medium">{result.completedOn}</dd>
          {result.roundName ? (
            <>
              <dt className="text-sm text-muted-foreground">Training round</dt>
              <dd className="font-medium">{result.roundName}</dd>
            </>
          ) : null}
        </dl>
        <p className="mt-6 text-sm">
          <Link href="/verify" className="text-primary underline-offset-4 hover:underline">
            Check another code
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
