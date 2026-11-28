import * as React from "react";

import { cn } from "@/lib/utils";

export interface TextareaProps extends React.ComponentProps<"textarea"> {
  textareaSize?: "sm" | "default";
}

function Textarea({
  className,
  textareaSize = "default",
  ...props
}: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      data-size={textareaSize}
      className={cn(
        "w-full min-w-0 rounded-sm border border-border bg-surface-sunken px-2.5 py-2 text-body text-foreground transition-colors duration-150 ease-(--ease-out-quart) outline-none placeholder:text-muted-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:ring-2 aria-invalid:ring-status-danger/30 data-[size=sm]:py-1.5 data-[size=sm]:text-caption",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
