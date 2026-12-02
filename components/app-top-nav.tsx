"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton, useUser } from "@clerk/nextjs";
import { useEffect, useId, useRef, useState, type ElementType } from "react";
import {
  Building2,
  CalendarDays,
  LogIn,
  LogOut,
  Menu,
  PlusSquare,
  Search,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { useAppNavSlotRef } from "@/components/app-nav-slot";
import { BrandLogo } from "@/components/brand-logo";
import { LoginRequiredLink } from "@/components/login-required-dialog";
import { NavUnderline } from "@/components/nav-underline";
import { ThemeToggle } from "@/components/theme-toggle";
import { useViewerAuth } from "@/components/viewer-auth";
import { analyticsClickAttributes } from "@/lib/analytics/click-attributes";
import { isAdminRole } from "@/lib/auth-role";

type NavLink = {
  href: string;
  icon: ElementType;
  label: string;
  requiresAuth?: boolean;
  /** Menu-only callout text. A link with one renders as a featured block
      between dividers (Airbnb's "Become a host" row) instead of a plain row. */
  description?: string;
};

/* `isSignedIn` is undefined until the browser knows (see useViewerAuth), which
   is also what the static HTML is rendered with. Unknown is shown as signed
   out: a browser with no remembered sign-in has almost certainly never signed
   in here, so the prerendered nav is already right for anonymous visitors
   and only a returning member's nav changes once the page is interactive. */
function buildLinks({
  isAdmin,
  isOrganizer,
  isSignedIn,
  profileHref,
}: {
  isAdmin: boolean;
  isOrganizer: boolean;
  isSignedIn: boolean | undefined;
  profileHref: string;
}): NavLink[] {
  return [
    ...(isAdmin ? [{ href: "/admin", icon: ShieldCheck, label: "Admin" }] : []),
    { href: "/hackathons", icon: Search, label: "Search" },
    // The viewer's own /account/<username> (profile + pipeline), same as the
    // avatar circle. The phone tab bar has no avatar, so it needs this entry.
    { href: profileHref, icon: CalendarDays, label: "My Hackathons", requiresAuth: true },
    { href: "/account/settings", icon: Settings, label: "Account settings", requiresAuth: true },
    ...(isSignedIn ? [] : [{ href: "/sign-in", icon: LogIn, label: "Login" }]),
    {
      href: "/submit",
      icon: PlusSquare,
      label: "Add a hackathon",
      requiresAuth: true,
      description: "You don't have to be an organizer. Tell us which hackathons we're missing.",
    },
    ...(isOrganizer ? [{ href: "/organizer", icon: Building2, label: "Organizer" }] : []),
  ];
}

/* Where "my page" lives. The username comes from the session token; until
   it's mirrored there (older accounts, before their first visit syncs it)
   the server-side redirect at /api/account/me looks it up instead. */
const PROFILE_FALLBACK_HREF = "/api/account/me";

function profileHrefFor(username: string | undefined) {
  return username ? `/account/${encodeURIComponent(username)}` : PROFILE_FALLBACK_HREF;
}

/* The redirect is a route handler, not a page, so it gets a plain anchor
   (full navigation) instead of a client-side <Link>. Signed-out visitors get
   the login prompt either way. */
function linkComponentFor(href: string, requiresAuth: boolean | undefined, isSignedIn: boolean | undefined) {
  if (requiresAuth && !isSignedIn) {
    return LoginRequiredLink;
  }

  return href === PROFILE_FALLBACK_HREF ? "a" : Link;
}

/* The active link is the one whose href is the longest matching prefix of the
   current path, so Clerk's sub-pages (/account/settings/security) still
   highlight Account settings. */
function activeHrefFor(links: NavLink[], pathname: string) {
  return links
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

const circleButton =
  "grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";

/* Initial-in-a-circle avatar, like Airbnb's; it opens the hacker profile
   (Clerk's account settings are in the menu). Signed-out visitors get a person
   glyph that leads to sign-in instead. */
function ProfileCircle({ href, isSignedIn }: { href: string; isSignedIn: boolean | undefined }) {
  const { user } = useUser();
  const initial = (
    user?.firstName?.[0] ??
    user?.username?.[0] ??
    user?.primaryEmailAddress?.emailAddress[0] ??
    ""
  ).toUpperCase();

  if (!isSignedIn) {
    return (
      <Link
        {...analyticsClickAttributes("nav_clicked", { element: "log_in", label: "Log in", href: "/sign-in" })}
        aria-label="Log in"
        className={`${circleButton} bg-ink/[0.06] text-ink hover:bg-ink/10`} href="/sign-in">
        <UserRound aria-hidden="true" className="size-5" />
      </Link>
    );
  }

  const props = {
    ...analyticsClickAttributes("nav_clicked", { element: "profile", label: "My profile", href }),
    "aria-label": "My profile",
    className: `${circleButton} bg-moss/20 text-[15px] font-semibold text-pine hover:bg-moss/30`,
    href,
    children: initial || <UserRound aria-hidden="true" className="size-5" />,
  };

  // See linkComponentFor: the fallback redirect needs a full navigation.
  return href === PROFILE_FALLBACK_HREF ? <a {...props} /> : <Link {...props} />;
}

/* Shared look for the menu's non-link rows (theme switch, Sign out). */
const menuButtonRow =
  "flex min-h-11 w-full items-center gap-3 px-5 text-left text-sm font-medium text-ink/75 transition-colors hover:bg-ink/[0.04] hover:text-ink focus-visible:bg-ink/[0.04] focus-visible:outline-none";

/* The ☰ button: a disclosure that drops down every link the old sidebar held,
   plus the light/dark switch and, when signed in, Sign out at the bottom. */
function NavMenu({
  activeHref,
  isSignedIn,
  links,
}: {
  activeHref?: string;
  isSignedIn: boolean | undefined;
  links: NavLink[];
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        {...analyticsClickAttributes("nav_clicked", { element: "menu_toggle", label: "Menu" })}
        aria-controls={menuId}
        aria-expanded={open}
        aria-label="Menu"
        className={`${circleButton} ${open ? "bg-ink/10" : "bg-ink/[0.06] hover:bg-ink/10"} text-ink`}
        onClick={() => setOpen((current) => !current)}
        ref={buttonRef}
        type="button"
      >
        <Menu aria-hidden="true" className="size-[18px]" strokeWidth={2.2} />
      </button>

      {open ? (
        <nav
          aria-label="Menu"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 overflow-hidden rounded-2xl border border-ink/10 bg-surface py-2 shadow-[0_18px_44px_-12px_rgba(27,25,23,0.3)]"
          id={menuId}
        >
          <ul>
            {links.map(({ description, href, icon: Icon, label, requiresAuth }) => {
              const active = href === activeHref;
              const NavigationLink = linkComponentFor(href, requiresAuth, isSignedIn);
              /* Only a confirmed signed-out visitor is stopped at the prompt;
                 while the answer is pending the click goes through and the
                 destination's own protection decides. */
              const promptProps = requiresAuth && isSignedIn === false ? { forcePrompt: true } : {};

              if (description) {
                /* Featured row: hairlines above and (unless it's last) below,
                   with an inset like Airbnb's dividers. */
                return (
                  <li
                    className="mx-5 my-2 border-t border-ink/10 pt-2 [&:not(:last-child)]:border-b [&:not(:last-child)]:pb-2"
                    key={href}
                  >
                    <NavigationLink
                      {...analyticsClickAttributes("nav_clicked", { element: "menu_link", label, href })}
                      aria-current={active ? "page" : undefined}
                      className="-mx-5 flex flex-col gap-1 px-5 py-3 transition-colors hover:bg-ink/[0.04] focus-visible:bg-ink/[0.04] focus-visible:outline-none"
                      href={href}
                      onClick={() => setOpen(false)}
                      {...promptProps}
                    >
                      <span className={`text-sm font-semibold ${active ? "text-pine" : "text-ink"}`}>{label}</span>
                      <span className="text-xs leading-snug text-ink/55">{description}</span>
                    </NavigationLink>
                  </li>
                );
              }

              return (
                <li key={href}>
                  <NavigationLink
                    {...analyticsClickAttributes("nav_clicked", { element: "menu_link", label, href })}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-3 px-5 text-sm font-medium transition-colors hover:bg-ink/[0.04] focus-visible:bg-ink/[0.04] focus-visible:outline-none ${
                      active ? "text-pine" : "text-ink/75 hover:text-ink"
                    }`}
                    href={href}
                    onClick={() => setOpen(false)}
                    {...promptProps}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {label}
                  </NavigationLink>
                </li>
              );
            })}
            {/* Always last, after Organizer too: it is a setting, not a
                page, so it closes out the menu below the link groups. */}
            <li>
              <ThemeToggle className={menuButtonRow} />
            </li>
            {/* Sign out is the very last row, set off by a hairline so it
                isn't hit by accident on the way to the theme switch.
                Signed-out visitors already have Login further up. */}
            {isSignedIn ? (
              <li>
                <div aria-hidden="true" className="mx-5 my-2 border-t border-ink/10" />
                <SignOutButton redirectUrl="/">
                  <button
                    {...analyticsClickAttributes("nav_clicked", { element: "sign_out", label: "Sign out" })}
                    className={menuButtonRow}
                    type="button"
                  >
                    <LogOut aria-hidden="true" className="size-4 shrink-0" />
                    Sign out
                  </button>
                </SignOutButton>
              </li>
            ) : null}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

export function AppTopNav() {
  const pathname = usePathname();
  const slotRef = useAppNavSlotRef();
  /* Read in the browser so the layout (and the static /hackathons page under
     it) never touches the session on the server. The role only decides which
     links are shown; /admin and /organizer check it again themselves. */
  const { isSignedIn, role, username } = useViewerAuth();
  const profileHref = profileHrefFor(username);
  const links = buildLinks({ isAdmin: isAdminRole(role), isOrganizer: role === "organizer", isSignedIn, profileHref });
  const activeHref = activeHrefFor(links, pathname);

  return (
    <>
      {/* Airbnb-style header: logo left, the page's center content (region
          tabs on /hackathons) in the middle, actions right. When a page fills
          the center slot it also continues the band below with its own search
          bar and bottom rule, so the header drops its own rule and its paper
          background (the :has()), letting the band's backdrop show through.
          The side columns are minmax(0,1fr) so they always stay equal and the
          center sits on the page's true midline, even when the actions are
          wider than the logo. With the search bar below, the header also
          takes the same 1rem on top that the band leaves above the bar,
          so the row sits midway between the page top and the bar's top. */}
      <header
        className="relative z-40 border-b border-ink/10 bg-paper has-[[data-nav-slot]:not(:empty)]:border-transparent has-[[data-nav-slot]:not(:empty)]:bg-transparent lg:has-[[data-nav-slot]:not(:empty)]:pt-4"
      >
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-x-4 px-5 sm:px-8 lg:grid lg:min-h-20 lg:has-[[data-nav-slot]:not(:empty)]:min-h-[68px] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-12">
          <Link
            {...analyticsClickAttributes("nav_clicked", { element: "logo", href: isSignedIn ? "/hackathons" : "/" })}
            className="flex min-h-16 items-center justify-self-start"
            href={isSignedIn ? "/hackathons" : "/"}
          >
            <BrandLogo />
          </Link>

          {/* Below lg the center content wraps onto its own row; empty, it
              collapses so other pages keep a single-row header. At lg it must
              stay in the grid even when empty, or the actions would slide
              into the middle column. */}
          <div
            className="order-last basis-full empty:hidden lg:order-none lg:basis-auto lg:empty:block"
            data-nav-slot=""
            ref={slotRef}
          />

          <div className="flex items-center gap-2 justify-self-end">
            <LoginRequiredLink
              {...analyticsClickAttributes("nav_clicked", {
                element: "add_hackathon",
                label: "Add a hackathon",
                href: "/submit",
              })}
              className="group hidden min-h-11 items-center whitespace-nowrap rounded-full px-4 text-[15px] font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine sm:inline-flex lg:max-[1079px]:hidden"
              href="/submit"
            >
              <span className="relative">
                Add a hackathon
                <NavUnderline />
              </span>
            </LoginRequiredLink>
            <ProfileCircle href={profileHref} isSignedIn={isSignedIn} />
            <NavMenu activeHref={activeHref} isSignedIn={isSignedIn} links={links} />
          </div>
        </div>
      </header>

      {/* Phone tab bar: fixed to the bottom so it survives scrolling, padded for
          the home-indicator inset, every tab sharing the width evenly. */}
      <nav
        aria-label="App navigation"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-ink/15 bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="flex items-stretch">
          {links.map(({ href, icon: Icon, label, requiresAuth }) => {
            const active = href === activeHref;
            const NavigationLink = linkComponentFor(href, requiresAuth, isSignedIn);

            return (
              <li className="flex-1" key={href}>
                <NavigationLink
                  {...analyticsClickAttributes("nav_clicked", { element: "tab_bar_link", label, href })}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  className="flex h-14 items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine"
                  href={href}
                  {...(requiresAuth && isSignedIn === false ? { forcePrompt: true } : {})}
                >
                  <Icon
                    aria-hidden="true"
                    className={`size-6 transition-colors ${active ? "text-pine" : "text-ink/45"}`}
                    strokeWidth={active ? 2.4 : 1.8}
                  />
                </NavigationLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
