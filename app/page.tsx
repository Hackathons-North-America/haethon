import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { CatalogDemo } from "@/components/landing/catalog-demo";
import { LANDING_DEMO } from "@/components/landing/catalog-demo-data";
import { HeroToolbox } from "@/components/landing/hero-toolbox";
import { LandingNav } from "@/components/landing/landing-nav";
import { TypewriterWord } from "@/components/landing/typewriter-word";
import { WatercolorBackdrop } from "@/components/watercolor-backdrop";
import { analyticsClickAttributes } from "@/lib/analytics/click-attributes";

const heroAudiences = ["Student", "Corporate", "Professional"] as const;

export default function Home() {
  // Signed-in visitors are redirected into the app by the proxy, keeping this
  // page fully static. The catalog demo's cards are frozen in
  // components/landing/catalog-demo-data.ts for the same reason.
  return (
    <main className="min-h-screen overflow-x-clip bg-surface text-ink">
      {/* The sky's height is chosen so the dome's peak crosses the toolbox
          about 39% of the way down, like a horizon behind it. It is the sum of
          the fixed heights above that point: nav (82) + section padding +
          eyebrow line (20) + art margin + 39% of the art's height. Change any
          of those and update the two numbers here. */}
      <div className="relative [--dome:max(24px,2.6vw)]">
        <WatercolorBackdrop dome className="absolute inset-x-0 top-0 h-[calc(288px+var(--dome))] xl:h-[calc(381px+var(--dome))]" />
        <LandingNav />

        <section className="relative px-6 pb-40 pt-16 text-center xl:pt-[122px]">
          <p className="text-[17px] font-medium leading-5">
            <span className="sr-only">Every Student, Corporate, and Professional Hackathon in North America</span>
            <span aria-hidden="true">
              Every <TypewriterWord words={heroAudiences} /> Hackathon in North America
            </span>
          </p>

          <div className="relative mt-8 xl:mt-11">
            <HeroToolbox className="relative mx-auto h-auto w-[240px] xl:w-[300px]" />

            {/* On wide screens the two halves flank the art, each tilted to
                follow the curve of the horizon; the empty middle column is the
                art's width. Below xl they stack under it. */}
            <h1 className="mx-auto mt-8 max-w-[22rem] text-[2.75rem] font-medium leading-[1.05] tracking-[-0.045em] sm:text-[3.25rem] xl:absolute xl:inset-x-0 xl:top-[79%] xl:mt-0 xl:grid xl:max-w-none xl:-translate-y-1/2 xl:grid-cols-[minmax(0,1fr)_300px_minmax(0,1fr)] xl:gap-16 xl:text-[clamp(2.875rem,3.6vw,4.375rem)]">
              <span className="block xl:origin-right xl:-rotate-[2.5deg] xl:whitespace-nowrap xl:text-right">
                Find a hackathon.
              </span>
              <span aria-hidden="true" className="hidden xl:block" />
              <span className="block xl:origin-left xl:rotate-[2.5deg] xl:whitespace-nowrap xl:text-left">
                Ship something.
              </span>
            </h1>
          </div>

          <p className="mx-auto mt-10 max-w-[600px] text-[18px] leading-[1.35] sm:text-[20px] xl:mt-[115px]">
            Hackathons move fast. Your plans need to keep up. Events across the US and Canada. Discovery, applications,
            check-in, and your hacker profile in one place. No spreadsheet required.
          </p>

          <Link
            {...analyticsClickAttributes("landing_clicked", {
              element: "hero_cta",
              label: "Browse hackathons",
              href: "/hackathons",
            })}
            className="mt-[34px] inline-flex h-[60px] items-center rounded-full bg-ink px-[26px] text-[20px] font-medium text-surface transition-colors hover:bg-ink/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            href="/hackathons"
          >
            Browse hackathons
          </Link>
        </section>
      </div>

      {/* Text on one side, the real catalog working on the other. Stacks
          below lg with the text first. */}
      <section aria-labelledby="catalog-demo-heading" className="px-4 pb-32 sm:px-6">
        <div className="mx-auto grid max-w-[1400px] items-center gap-10 p-6 sm:p-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,11fr)] lg:gap-14 lg:p-12">
          <div className="max-w-[32rem] lg:pl-2">
            <h2 className="text-[22px] font-medium leading-[1.2] tracking-[-0.02em] sm:text-[30px]" id="catalog-demo-heading">
              Every hackathon, one list
            </h2>
            <p className="mt-1 text-[22px] leading-[1.2] tracking-[-0.02em] text-ink/55 sm:text-[30px]">
              Filter by country, date, and format across the US and Canada, and upvote the events worth showing up for.
            </p>
            <Link
              {...analyticsClickAttributes("landing_clicked", {
                element: "catalog_section_link",
                label: "Explore the catalog",
                href: "/hackathons",
              })}
              className="group mt-7 inline-flex items-center gap-1.5 text-[18px] font-medium text-ember focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ember"
              href="/hackathons"
            >
              Explore the catalog
              <ArrowRight aria-hidden="true" className="size-[18px] transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          <CatalogDemo data={LANDING_DEMO} />
        </div>
      </section>
    </main>
  );
}
