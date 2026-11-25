import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormField } from "@/components/ui/form";

const schema = z.object({
  quantidade: z.string().transform(Number),
});

export function TransformedQuantityField() {
  const form = useForm<z.input<typeof schema>, undefined, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { quantidade: "1" },
  });

  return (
    <FormField
      control={form.control}
      name="quantidade"
      render={({ field }) => <input {...field} />}
    />
  );
}
