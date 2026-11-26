import { Layers3 } from "lucide-react";
import Link from "next/link";

export function Brand() {
  return (
    <Link
      className="inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      href="/"
    >
      <span className="grid size-9 place-items-center rounded-[10px] bg-primary text-primary-foreground">
        <Layers3 aria-hidden="true" className="size-[19px]" />
      </span>
      <span className="text-[21px] font-bold tracking-tight">Aevus</span>
    </Link>
  );
}
