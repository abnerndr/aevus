import type { LucideIcon } from "lucide-react";

import { PageHeading } from "@/components/panel/page-heading";
import { Card, CardContent } from "@/components/ui/card";

export function ModulePlaceholder({
  title,
  description,
  message,
  icon: Icon,
}: {
  title: string;
  description: string;
  message: string;
  icon: LucideIcon;
}) {
  return (
    <div className="space-y-7">
      <PageHeading title={title} description={description} />
      <Card>
        <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <h2 className="text-lg font-semibold">Área em preparação</h2>
          <p className="max-w-sm text-sm text-pretty text-muted-foreground">{message}</p>
        </CardContent>
      </Card>
    </div>
  );
}
