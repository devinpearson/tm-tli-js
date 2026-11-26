import { Suspense } from "react";

import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md text-center">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
