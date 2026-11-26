import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** A plain GET form to /verify, so it works without JavaScript. */
export function VerifyForm({ defaultValue }: { defaultValue?: string }) {
  return (
    <form action="/verify" method="get" className="space-y-3">
      <Label htmlFor="certificate-code">Certificate code</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="certificate-code"
          name="code"
          required
          maxLength={40}
          defaultValue={defaultValue}
          placeholder="TLI-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="h-11 font-mono uppercase"
        />
        <Button type="submit" className="min-h-11">
          Check code
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        The code is printed at the bottom of the certificate.
      </p>
    </form>
  );
}
