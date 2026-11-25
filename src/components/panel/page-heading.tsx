export function PageHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-1.5">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      <p className="max-w-2xl text-sm text-pretty text-muted-foreground sm:text-base">
        {description}
      </p>
    </div>
  );
}
