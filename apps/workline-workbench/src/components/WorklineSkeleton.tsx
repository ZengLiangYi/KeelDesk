import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function WorklineSkeleton() {
  return (
    <div
      role="progressbar"
      aria-label="正在初始化 KeelDesk Workline 工作台"
      aria-busy="true"
      className="flex min-h-dvh w-full flex-col bg-background text-foreground md:h-dvh md:overflow-clip"
    >
      <header className="shrink-0 border-b border-border-subtle bg-surface-panel px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton className="size-8 shrink-0 rounded-md" />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-36 rounded-xs" />
                <Skeleton className="h-5 w-20 rounded-xs" />
              </div>
              <Skeleton className="h-4 w-52 rounded-xs" />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Skeleton className="h-7 w-28 rounded-sm" />
            <Skeleton className="h-7 w-20 rounded-sm" />
          </div>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        <Card size="sm" className="shrink-0">
          <CardContent className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-6 w-36 rounded-sm" />
              <Skeleton className="h-6 w-28 rounded-sm" />
            </div>
            <Skeleton className="h-14 w-full rounded-sm" />
          </CardContent>
        </Card>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
          <Card
            size="sm"
            className="flex min-h-0 min-w-0 flex-col lg:col-span-7"
          >
            <CardHeader className="border-b">
              <Skeleton className="h-4 w-32 rounded-xs" />
              <Skeleton className="h-3.5 w-56 rounded-xs" />
              <CardAction>
                <Skeleton className="h-5 w-16 rounded-xs" />
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              <Skeleton className="h-14 w-full rounded-md" />
              <Skeleton className="h-14 w-full rounded-md" />
              <Skeleton className="h-14 w-11/12 rounded-md" />
            </CardContent>
          </Card>

          <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:col-span-5">
            <Card size="sm" className="shrink-0">
              <CardHeader className="border-b">
                <Skeleton className="h-4 w-28 rounded-xs" />
                <CardAction>
                  <Skeleton className="h-5 w-14 rounded-xs" />
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <Skeleton className="h-12 w-full rounded-md" />
              </CardContent>
            </Card>

            <Card size="sm" className="flex min-h-0 flex-1 flex-col">
              <CardHeader className="border-b">
                <Skeleton className="h-4 w-28 rounded-xs" />
                <CardAction>
                  <Skeleton className="h-5 w-14 rounded-xs" />
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <Skeleton className="h-16 w-full rounded-md" />
                <Skeleton className="h-16 w-full rounded-md" />
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-border-subtle bg-surface-subtle px-4">
        <Skeleton className="h-3 w-48 rounded-xs" />
        <Skeleton className="h-3 w-36 rounded-xs" />
      </footer>
    </div>
  );
}
