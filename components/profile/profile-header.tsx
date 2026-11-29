import { GraduationCap } from "lucide-react";

import { getInitials } from "@/components/profile/profile-primitives";
import type { ProfileLink } from "@/components/profile/profile-sections";
import { profileFocusRingClassName } from "@/components/profile/profile-styles";

// Presentational only (no hooks, no server-only imports): rendered by the
// public share page and by the owner's client-side account form.

export function ProfileHeader({
  name,
  username,
  school,
  bio,
  links,
  actions,
}: {
  name: string;
  username?: string | null;
  school?: string | null;
  bio?: string | null;
  links: ProfileLink[];
  /**
   * Quiet text buttons in one row above the profile, aligned right. Callers
   * keep them compact so the row fits a 360px phone without wrapping.
   */
  actions?: React.ReactNode;
}) {
  const displayName = name.trim() || "Hacker";
  const handle = username?.trim();
  const schoolName = school?.trim();
  const bioText = bio?.trim();

  return (
    <header>
      {actions ? <div className="-mr-3 flex min-w-0 items-center justify-end gap-1">{actions}</div> : null}

      {/* Everything else is one centered column: avatar, name, handle, then
          the bio and links. */}
      <div className={`flex flex-col items-center text-center ${actions ? "mt-6 sm:mt-8" : ""}`}>
        <div
          aria-hidden="true"
          className="grid size-24 shrink-0 select-none place-items-center rounded-full border border-ink/10 bg-pine-soft text-3xl font-semibold tracking-tight text-pine sm:size-28 sm:text-4xl"
        >
          {getInitials(displayName) || "H"}
        </div>

        <h1 className="mt-5 max-w-full break-words text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {displayName}
        </h1>

        {handle || schoolName ? (
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-base text-ink/55">
            {handle ? <span className="break-all">@{handle}</span> : null}
            {handle && schoolName ? <span aria-hidden="true">·</span> : null}
            {schoolName ? (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <GraduationCap aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 break-words">{schoolName}</span>
              </span>
            ) : null}
          </p>
        ) : null}

        {bioText ? (
          <p className="mt-4 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-ink/75">{bioText}</p>
        ) : null}

        {links.length > 0 ? (
          <ul aria-label="Links" className={`flex flex-wrap items-center justify-center ${bioText ? "mt-2" : "mt-1"}`}>
            {links.map(({ href, icon: Icon, label, platform }) => {
              const accessibleName = platform ? `${platform}: ${label}` : label;

              return (
                <li key={href}>
                  <a
                    aria-label={accessibleName}
                    className={`grid size-11 place-items-center rounded-full text-ink/55 transition-colors hover:bg-ink/[0.05] hover:text-ink ${profileFocusRingClassName}`}
                    href={href}
                    rel="noreferrer nofollow"
                    target="_blank"
                    title={accessibleName}
                  >
                    <Icon aria-hidden="true" className="size-[18px]" />
                  </a>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </header>
  );
}
