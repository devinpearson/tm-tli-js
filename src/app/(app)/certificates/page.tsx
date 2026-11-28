import { Award, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ButtonLink, ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { formatCertificateDate, listCertificatesForUser } from "@/lib/certificates";
import { completionImpact, completionImpactSummary } from "@/lib/completion-impact";
import { getTimeZone, listRounds, roundForCompletion } from "@/lib/training-rounds";

export const metadata: Metadata = {
  title: "Certificates | TLI Training",
};

export default async function CertificatesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const [certificates, rounds] = await Promise.all([
    listCertificatesForUser(session.user.id),
    listRounds(),
  ]);
  const timeZone = getTimeZone();
  // What each officer-training completion counted for, from its snapshot (no live club total).
  const countedFor = new Map(
    certificates.map((certificate) => [
      certificate.certificateCode,
      completionImpactSummary(
        completionImpact({
          completion: certificate,
          officerTraining: certificate.officerTraining === true,
          round: roundForCompletion(rounds, certificate.completedAt, timeZone),
        }),
      ),
    ]),
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Certificates</h2>
        <p className="mt-1 text-muted-foreground">
          One for every course you complete. Anyone can check a certificate&apos;s code at{" "}
          <Link
            href="/verify"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            /verify
          </Link>
          .
        </p>
      </div>

      {certificates.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="size-5 text-muted-foreground" />
              No certificates yet
            </CardTitle>
            <CardDescription>
              Finish a course to earn one: watch each required lesson through, then confirm the
              attestation at the end of the course. Your certificate appears here straight away.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ButtonLink href="/courses">Browse courses</ButtonLink>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {certificates.map((certificate) => (
            <li key={certificate.certificateCode}>
              <Card>
                <CardHeader>
                  <CardTitle>{certificate.courseTitle}</CardTitle>
                  <CardDescription>
                    Completed {formatCertificateDate(certificate.completedAt)}
                    {/* A deleted course can't say whether it was officer training: show the round. */}
                    {certificate.officerTraining === null && certificate.roundName
                      ? ` · ${certificate.roundName}`
                      : null}
                  </CardDescription>
                  {countedFor.get(certificate.certificateCode) ? (
                    <p className="text-sm">{countedFor.get(certificate.certificateCode)}</p>
                  ) : null}
                </CardHeader>
                <CardContent className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    Code{" "}
                    <span className="font-mono font-medium text-foreground">
                      {certificate.certificateCode}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <ButtonLink href={`/certificates/${certificate.certificateCode}`}>
                      View certificate
                    </ButtonLink>
                    <ExternalButtonLink
                      href={`/api/certificates/${certificate.certificateCode}/pdf`}
                      download
                      variant="outline"
                    >
                      <Download className="size-4" />
                      Download PDF
                    </ExternalButtonLink>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
