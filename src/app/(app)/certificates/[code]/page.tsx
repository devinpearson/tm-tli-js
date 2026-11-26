import { ArrowLeft, Download } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import {
  CertificateDocument,
  CertificatePrintStyles,
} from "@/components/certificates/certificate-document";
import { PrintButton } from "@/components/certificates/print-button";
import { ShareButton } from "@/components/certificates/share-button";
import { ButtonLink, ExternalButtonLink } from "@/components/ui/button-link";
import { auth } from "@/lib/auth";
import { buildCertificateContent, getAppOrigin, getOwnCertificate } from "@/lib/certificates";

export const metadata: Metadata = {
  title: "Certificate | TLI Training",
  robots: { index: false, follow: false },
};

export default async function CertificatePage({ params }: { params: Promise<{ code: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { code } = await params;
  // Unknown codes and other people's certificates get the same 404.
  const certificate = await getOwnCertificate(code, session.user.id);
  if (!certificate) notFound();
  if (certificate.completion.certificateCode !== code) {
    redirect(`/certificates/${certificate.completion.certificateCode}`);
  }

  const content = buildCertificateContent(
    certificate.completion,
    certificate.round,
    await getAppOrigin(),
  );

  return (
    <div className="space-y-4">
      <CertificatePrintStyles />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <ButtonLink href="/certificates" variant="ghost">
          <ArrowLeft className="size-4" />
          All certificates
        </ButtonLink>
        <div className="flex flex-wrap gap-2">
          <ExternalButtonLink href={`/api/certificates/${content.code}/pdf`} download>
            <Download className="size-4" />
            Download PDF
          </ExternalButtonLink>
          <ShareButton
            url={content.verifyUrl}
            text={`I completed "${content.courseTitle}" on TLI Training. Check my certificate:`}
          />
          <PrintButton />
        </div>
      </div>
      <CertificateDocument content={content} />
    </div>
  );
}
