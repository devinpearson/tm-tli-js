import { LearnerShell } from "@/components/layout/learner-shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <LearnerShell>{children}</LearnerShell>;
}
