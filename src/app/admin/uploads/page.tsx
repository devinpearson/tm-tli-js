import Link from "next/link";
import { redirect } from "next/navigation";

import { listUploads, type UploadListItem } from "@/app/api/admin/uploads/storage";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getTimeZone } from "@/lib/training-rounds";
import { formatBytes, typeOfStoredName } from "@/lib/uploads";

import { DeleteUploadButton } from "./delete-upload-button";

function typeLabel(upload: UploadListItem) {
  return typeOfStoredName(upload.storedName)?.label ?? upload.contentType;
}

function Uses({ upload }: { upload: UploadListItem }) {
  if (upload.uses.length === 0) return <span className="text-muted-foreground">Not used</span>;
  return (
    <ul className="space-y-1">
      {upload.uses.map((use) => (
        <li key={`${use.courseId}-${use.place}`}>
          {use.place} in{" "}
          <Link className="underline underline-offset-2" href={`/admin/courses/${use.courseId}`}>
            {use.courseTitle}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Actions({ upload }: { upload: UploadListItem }) {
  return upload.uses.length === 0 ? (
    <DeleteUploadButton id={upload.id} name={upload.originalName} />
  ) : (
    <span className="text-xs text-muted-foreground">In use: change those links to delete it</span>
  );
}

export default async function AdminUploadsPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const uploads = await listUploads();
  const totalBytes = uploads.reduce((sum, upload) => sum + upload.sizeBytes, 0);
  const timeZone = getTimeZone();
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Uploads</h2>
        <p className="mt-1 text-muted-foreground">
          Videos and downloads uploaded from the course editor, newest first, and the lessons and
          modules that link to them. A file can be deleted once nothing uses it. Times are in{" "}
          {timeZone}.
        </p>
      </div>

      {uploads.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing uploaded yet. Use the Upload buttons in the course editor.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {uploads.length} file{uploads.length === 1 ? "" : "s"}, {formatBytes(totalBytes)} in all
          </p>

          <div className="space-y-3 md:hidden">
            {uploads.map((upload) => (
              <Card key={upload.id}>
                <CardHeader>
                  <CardTitle className="text-base break-words">
                    <a className="underline underline-offset-2" href={upload.url}>
                      {upload.originalName}
                    </a>
                  </CardTitle>
                  <CardDescription>
                    {typeLabel(upload)} · {formatBytes(upload.sizeBytes)} ·{" "}
                    {dateFormat.format(upload.createdAt)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <Uses upload={upload} />
                  <Actions upload={upload} />
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="hidden overflow-x-auto rounded-lg border [contain:inline-size] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>File</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead>Used in</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {uploads.map((upload) => (
                  <TableRow key={upload.id}>
                    <TableCell className="max-w-[16rem] align-top whitespace-normal break-words">
                      <a className="underline underline-offset-2" href={upload.url}>
                        {upload.originalName}
                      </a>
                      <div className="text-xs text-muted-foreground">{upload.url}</div>
                    </TableCell>
                    <TableCell className="align-top">
                      <Badge variant="secondary">{typeLabel(upload)}</Badge>
                    </TableCell>
                    <TableCell className="align-top text-right tabular-nums">
                      {formatBytes(upload.sizeBytes)}
                    </TableCell>
                    <TableCell className="align-top">
                      <time dateTime={upload.createdAt.toISOString()}>
                        {dateFormat.format(upload.createdAt)}
                      </time>
                      {upload.uploadedBy ? (
                        <div className="text-xs text-muted-foreground">{upload.uploadedBy}</div>
                      ) : null}
                    </TableCell>
                    <TableCell className="min-w-[14rem] align-top whitespace-normal">
                      <Uses upload={upload} />
                    </TableCell>
                    <TableCell className="align-top">
                      <Actions upload={upload} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
