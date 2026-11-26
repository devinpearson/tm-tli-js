import { VerifyForm } from "@/components/certificates/verify-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function CertificateNotFound() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Certificate not found</CardTitle>
        <CardDescription>
          No certificate has this code. Check it against the certificate: codes look like
          TLI-XXXX-XXXX.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <VerifyForm />
      </CardContent>
    </Card>
  );
}
