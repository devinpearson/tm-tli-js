import { redirect } from "next/navigation";

import { VerifyForm } from "@/components/certificates/verify-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { normalizeCertificateCode } from "@/lib/completions";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code } = await searchParams;
  const typed = (Array.isArray(code) ? code[0] : code)?.trim().slice(0, 64);
  if (typed) {
    // Malformed codes go to the same result page as unknown ones, so both get the same answer.
    redirect(`/verify/${normalizeCertificateCode(typed) ?? encodeURIComponent(typed)}`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Verify a certificate</CardTitle>
        <CardDescription>
          Enter the code from a Toastmasters Leadership Institute certificate to check that it is
          genuine.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <VerifyForm />
      </CardContent>
    </Card>
  );
}
