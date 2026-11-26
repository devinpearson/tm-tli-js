import { Award } from "lucide-react";

import { ButtonLink } from "@/components/ui/button-link";
import { getLatestCertificateCode } from "@/lib/certificates";

/**
 * "View certificate" for the learner's latest completion of a course, or nothing if they haven't
 * completed it. A server component: it runs its own query.
 */
export async function CertificateLink({
  courseId,
  userId,
  className,
}: {
  courseId: string;
  userId: string;
  className?: string;
}) {
  const code = await getLatestCertificateCode(userId, courseId);
  if (!code) return null;

  return (
    <ButtonLink href={`/certificates/${code}`} variant="outline" className={className}>
      <Award className="size-4" />
      View certificate
    </ButtonLink>
  );
}
