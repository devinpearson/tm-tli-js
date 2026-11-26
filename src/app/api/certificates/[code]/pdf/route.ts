import { auth } from "@/lib/auth";
import {
  buildCertificateContent,
  certificatePdfFilename,
  getAppOrigin,
  getOwnCertificate,
  renderCertificatePdf,
} from "@/lib/certificates";

/** The learner's own certificate as an A4 landscape PDF. Anyone else's code is a 404. */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { code } = await params;
  const certificate = await getOwnCertificate(code, session.user.id);
  if (!certificate) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const content = buildCertificateContent(
    certificate.completion,
    certificate.round,
    await getAppOrigin(),
  );
  const pdf = await renderCertificatePdf(content);

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${certificatePdfFilename(content.code)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
