import { MapPin } from "lucide-react";
import { Avatar, Badge } from "@/components/ui/primitives";
import { formatDateTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { PhotoGallery } from "./lightbox";
import { RepairControls } from "./repair-controls";
import { RepairTimeline, type TimelineEvent } from "./repair-timeline";
import { REPAIR_META, SEVERITY_META, type RepairStatus, type Severity } from "./status";

export type ReportView = {
  id: string;
  description: string;
  severity: Severity;
  status: RepairStatus;
  location: string | null;
  reporterName: string;
  reporterImage: string | null;
  createdAt: string;
  photos: string[];
  timeline: TimelineEvent[];
  title?: string;
};

export function ReportCard({ report, canRepair, defaultOpen = true }: { report: ReportView; canRepair: boolean; defaultOpen?: boolean }) {
  const sev = SEVERITY_META[report.severity];
  return (
    <details open={defaultOpen} className={cn("group card overflow-hidden", report.severity === "safety" && report.status !== "closed" && "ring-1 ring-danger/50")}>
      <summary className="flex cursor-pointer list-none items-start gap-3 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
        <Avatar name={report.reporterName} src={report.reporterImage} size="sm" />
        <div className="min-w-0 flex-1">
          {report.title ? <p className="mb-0.5 text-sm font-semibold">{report.title}</p> : null}
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={sev.tone}>{sev.label}</Badge>
            <Badge tone={REPAIR_META[report.status].tone} dot>
              {REPAIR_META[report.status].label}
            </Badge>
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm text-ink group-open:line-clamp-none">{report.description}</p>
          <p className="mt-1 text-xs text-ink-3">
            {report.reporterName} · <time dateTime={report.createdAt} title={formatDateTime(new Date(report.createdAt))}>{relativeTime(new Date(report.createdAt))}</time>
            {report.location ? (
              <span className="ml-1 inline-flex items-center gap-0.5">
                · <MapPin className="size-3" /> {report.location}
              </span>
            ) : null}
          </p>
        </div>
      </summary>
      <div className="space-y-4 border-t border-line px-4 pb-5 pt-4 sm:px-5">
        {report.photos.length ? <PhotoGallery photos={report.photos} /> : null}
        <div>
          <p className="label-mono mb-3">// repair progress</p>
          <RepairTimeline events={report.timeline} status={report.status} />
        </div>
        {canRepair ? <RepairControls reportId={report.id} status={report.status} /> : null}
      </div>
    </details>
  );
}
