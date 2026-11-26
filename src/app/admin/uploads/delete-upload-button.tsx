"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { sendJson } from "@/components/admin/course-editor/api";
import { ConfirmDialog } from "@/components/admin/course-editor/confirm-dialog";
import { Button } from "@/components/ui/button";

/** Deletes an unused upload after asking. The server refuses (409) if it's in use by then. */
export function DeleteUploadButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="destructive"
        className="min-h-11"
        aria-label={`Delete ${name}`}
        onClick={() => setOpen(true)}
      >
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete "${name}"?`}
        confirmLabel="Delete file"
        busyLabel="Deleting…"
        onConfirm={async () => {
          const result = await sendJson(`/api/admin/uploads/${id}`, "DELETE");
          if (!result.ok) return result.error;
          router.refresh();
          return null;
        }}
      >
        <p>
          No lesson or module links to this file. It is removed from the server. This can't be
          undone.
        </p>
      </ConfirmDialog>
    </>
  );
}
