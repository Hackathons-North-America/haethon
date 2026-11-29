const block = "rounded bg-ink/10";

/* Mirrors the owner's layout in page.tsx: quiet owner actions top right, the
   centered avatar, name and handle, the stats strip, then Pinned and the
   Upcoming and Past lists. */
export default function AccountProfileLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading profile"
      className="min-h-[calc(100vh-80px)] px-4 pb-16 pt-8 sm:px-8 sm:pt-12 lg:px-12"
    >
      <div className="mx-auto w-full max-w-[760px] animate-pulse space-y-12 motion-reduce:animate-none sm:space-y-14">
        <div className="space-y-8">
          <div>
            <div className="flex justify-end gap-2">
              {["w-24", "w-24", "w-16"].map((width, index) => (
                <div className={`h-11 rounded-full bg-ink/10 ${width}`} key={index} />
              ))}
            </div>
            <div className="mt-6 flex flex-col items-center sm:mt-8">
              <div className="size-24 rounded-full bg-ink/10 sm:size-28" />
              <div className={`${block} mt-5 h-8 w-56 max-w-full sm:h-9`} />
              <div className={`${block} mt-3 h-4 w-32`} />
            </div>
          </div>

          <div className="grid grid-cols-3 rounded-3xl border border-ink/10 py-4 sm:py-5">
            {[0, 1, 2].map((item) => (
              <div
                className="flex flex-col items-center gap-2 border-l border-ink/10 px-2 first:border-l-0"
                key={item}
              >
                <div className={`${block} h-6 w-10`} />
                <div className={`${block} h-4 w-20 max-w-full`} />
              </div>
            ))}
          </div>
        </div>

        <section className="space-y-4">
          <div className={`${block} h-7 w-24`} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-28 rounded-2xl border border-ink/10 bg-surface" />
            <div className="h-28 rounded-2xl border border-ink/10 bg-surface" />
          </div>
        </section>

        {["w-28", "w-16"].map((titleWidth) => (
          <section className="space-y-4" key={titleWidth}>
            <div className="flex items-center justify-between gap-4">
              <div className={`${block} h-7 ${titleWidth}`} />
              <div className={`${block} h-4 w-40`} />
            </div>
            <div className="divide-y divide-ink/10 border-y border-ink/10">
              {[0, 1, 2].map((item) => (
                <div className="flex min-h-20 items-center gap-4 py-3" key={item}>
                  <div className="size-12 shrink-0 rounded-xl bg-ink/10" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className={`${block} h-4 w-1/2`} />
                    <div className={`${block} h-3 w-1/3`} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
