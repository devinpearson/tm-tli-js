import { RegisterForm } from "@/components/auth/register-form";
import { isRegistrationBlock, REGISTRATION_BLOCK_MESSAGES } from "@/lib/registration";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  // Set by the sign-in callback when a confirmation link can't create the account.
  const { error } = await searchParams;
  const reason = typeof error === "string" && isRegistrationBlock(error) ? error : null;
  return <RegisterForm initialError={reason ? REGISTRATION_BLOCK_MESSAGES[reason] : null} />;
}
