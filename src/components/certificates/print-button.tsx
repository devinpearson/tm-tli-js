"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";

export function PrintButton() {
  return (
    <Button type="button" variant="outline" className="min-h-11" onClick={() => window.print()}>
      <Printer className="size-4" />
      Print
    </Button>
  );
}
