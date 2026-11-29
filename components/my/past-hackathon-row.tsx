"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BadgeCheck, Check, KeyRound, Link2, Pin, Trophy } from "lucide-react";

import { useHackathonPanelOpen } from "@/components/hackathon-panel-open";
import { IntentPrefetchLink } from "@/components/intent-prefetch-link";
import { HackathonThumb } from "@/components/my/hackathon-thumb";
import { IconTooltip } from "@/components/my/icon-tooltip";
import {
  myFocusRingClassName,
  myIconButtonClassName,
  myInputClassName,
  myRevealOnHoverClassName,
  mySmallGhostButtonClassName,
  mySmallPrimaryButtonClassName,
  mySmallSecondaryButtonClassName,
} from "@/components/my/my-styles";
import { winnerTextClassName } from "@/components/profile/profile-styles";
import { RemoveHackathonControl } from "@/components/remove-hackathon-control";
import { reportBackgroundFailure } from "@/lib/client/background-actions";
import { sendRequest } from "@/lib/client/request";
import { showToast } from "@/lib/client/toast-store";
import { useKeyedLatestSave } from "@/lib/client/use-latest-save";

export type PastStatus = "attended" | "won" | "ended";

/** One finished hackathon on the viewer's Past list, shaped on the server. */
export type PastItem = {
  userHackathonId: string;
  hackathonId: string;
  name: string;
  slug: string;
  image: string | null;
  dateLabel: string;
  location: string;
  status: PastStatus;
  awardName: string | null;
  devpostUrl: string | null;
  isPinned: boolean;
  /** An organizer, admin or the system verified the viewer's attendance. */
  attendanceVerified: boolean;
  /** Organizer check-in codes can be redeemed right now (from the start
      until a few days after the end). */
  checkinOpen: boolean;
};

type ResultFields = Pick<PastItem, "status" | "awardName" | "devpostUrl" | "isPinned">;

/** One background save of a past hackathon's result fields. */
type ResultSave = {
  /* Saves with the same key replace each other (last click wins). */
  key: "pin" | "result" | "link";
  patch: Partial<ResultFields>;
  failureMessage: string;
  /* Called when the save fails, after the fields are rolled back. */
  onFailed?: () => void;
};

function patchToRequestBody(patch: Partial<ResultFields>) {
  return {
    ...(patch.status !== undefined ? { applicationStatus: patch.status } : {}),
    ...(patch.awardName !== undefined ? { awardName: patch.awardName } : {}),
    ...(patch.devpostUrl !== undefined ? { devpostUrl: patch.devpostUrl } : {}),
    ...(patch.isPinned !== undefined ? { isPinned: patch.isPinned } : {}),
  };
}

/* A finished hackathon on the Past list of the owner's /account/<username>. An ended one the
   viewer hasn't confirmed asks "did you go?" with a Mark attended button; an
   attended or won one gets pin, win and project-link icon buttons whose forms
   open under the row. Every action shows immediately: the row owns an
   optimistic copy of its fields and saves in the background, one request per
   kind of change with the last click winning. A failed save restores the
   confirmed values with a toast, and a failed form reopens with what was
   typed.

   Attended rows that aren't verified yet also offer "Check in" while the
   organizer's check-in window is open: the code form opens under the row
   like the others, and a redeemed code marks the row Verified. */
export function PastHackathonRow({ item }: { item: PastItem }) {
  const router = useRouter();
  const panelOpen = useHackathonPanelOpen();
  const [removed, setRemoved] = useState(false);

  const serverFields: ResultFields = {
    status: item.status,
    awardName: item.awardName,
    devpostUrl: item.devpostUrl,
    isPinned: item.isPinned,
  };
  const serverKey = `${item.status}|${item.awardName}|${item.devpostUrl}|${item.isPinned}`;
  const [fields, setFields] = useState(serverFields);
  /* What the server has confirmed; failed saves roll back to it. */
  const [confirmed, setConfirmed] = useState(serverFields);
  const [syncedKey, setSyncedKey] = useState(serverKey);
  const [saving, setSaving] = useState(false);

  const [openForm, setOpenForm] = useState<"win" | "link" | "checkin" | null>(null);
  const [award, setAward] = useState("");
  const [link, setLink] = useState("");
  const [checkinCode, setCheckinCode] = useState("");
  const [checkinPending, setCheckinPending] = useState(false);
  const [checkinError, setCheckinError] = useState<string | null>(null);

  // Adopt fresh server props after a refresh, unless this row has saves
  // still in flight (their refresh will follow once they land).
  if (syncedKey !== serverKey && !saving) {
    setSyncedKey(serverKey);
    setFields(serverFields);
    setConfirmed(serverFields);
  }

  const { save, isSaving } = useKeyedLatestSave<string, ResultSave, unknown>(
    (_key, { patch }) =>
      sendRequest(`/api/user-hackathons/${encodeURIComponent(item.userHackathonId)}`, {
        method: "PATCH",
        json: patchToRequestBody(patch),
      }),
    {
      onSuccess: (_result, { patch }) => {
        setConfirmed((current) => ({ ...current, ...patch }));

        if (!isSaving()) {
          setSaving(false);
          router.refresh();
        }
      },
      onError: (error, value) => {
        const rollback = Object.fromEntries(
          Object.keys(value.patch).map((key) => [key, confirmed[key as keyof ResultFields]])
        ) as Partial<ResultFields>;

        setFields((current) => ({ ...current, ...rollback }));
        if (!isSaving()) {
          setSaving(false);
        }

        value.onFailed?.();
        reportBackgroundFailure(error, { message: value.failureMessage, retry: () => apply(value) });
      },
    }
  );

  function apply(value: ResultSave) {
    setFields((current) => ({ ...current, ...value.patch }));
    setSaving(true);
    save(value.key, value);
  }

  function toggleCheckin() {
    setCheckinCode("");
    setCheckinError(null);
    setOpenForm((current) => (current === "checkin" ? null : "checkin"));
  }

  /* Not optimistic like the other actions: the code has to be right, so the
     form waits for the server's answer and shows its error in place. */
  async function submitCheckin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const code = checkinCode.trim();

    if (!code || checkinPending) {
      return;
    }

    setCheckinPending(true);
    setCheckinError(null);

    try {
      const response = await fetch(`/api/hackathons/${encodeURIComponent(item.hackathonId)}/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;

      if (response.ok) {
        setOpenForm(null);
        setCheckinCode("");
        showToast({ message: `Attendance at ${item.name} verified` });
        router.refresh();
      } else {
        setCheckinError(typeof payload?.error === "string" ? payload.error : "That code couldn't be redeemed.");
      }
    } catch {
      setCheckinError("Something went wrong. Try again.");
    } finally {
      setCheckinPending(false);
    }
  }

  function toggleForm(form: "win" | "link") {
    setAward(fields.awardName ?? "");
    setLink(fields.devpostUrl ?? "");
    setOpenForm((current) => (current === form ? null : form));
  }

  function markAttended() {
    apply({ key: "result", patch: { status: "attended" }, failureMessage: `Couldn't mark ${item.name} as attended.` });
  }

  function togglePinned() {
    const nextPinned = !fields.isPinned;

    apply({
      key: "pin",
      patch: { isPinned: nextPinned },
      failureMessage: nextPinned ? `Couldn't pin ${item.name} to your profile.` : `Couldn't unpin ${item.name}.`,
    });
  }

  function submitWin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!award.trim()) {
      return;
    }

    const typedAward = award;
    const typedLink = link;

    setOpenForm(null);
    apply({
      key: "result",
      patch: { status: "won", awardName: award.trim(), devpostUrl: link.trim() || null },
      failureMessage: `Couldn't save your win for ${item.name}.`,
      // Reopen the form with what was typed so nothing has to be re-entered.
      onFailed: () => {
        setAward(typedAward);
        setLink(typedLink);
        setOpenForm("win");
      },
    });
  }

  function removeWin() {
    setOpenForm(null);
    setAward("");
    apply({
      key: "result",
      patch: { status: "attended", awardName: null },
      failureMessage: `Couldn't undo the win for ${item.name}.`,
    });
  }

  function submitLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const typedLink = link;

    setOpenForm(null);
    apply({
      key: "link",
      patch: { devpostUrl: link.trim() || null },
      failureMessage: `Couldn't save the project link for ${item.name}.`,
      onFailed: () => {
        setLink(typedLink);
        setOpenForm("link");
      },
    });
  }

  if (removed) {
    return null;
  }

  const won = fields.status === "won";
  const ended = fields.status === "ended";
  const canCheckIn = !ended && !item.attendanceVerified && item.checkinOpen;

  return (
    <li className="group">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <HackathonThumb image={item.image} name={item.name} size="sm" />
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <IntentPrefetchLink
                className={`truncate rounded-sm font-semibold tracking-tight text-ink underline-offset-4 hover:text-pine hover:underline ${myFocusRingClassName}`}
                href={`/hackathons/${item.slug}`}
                replace={panelOpen}
                scroll={false}
              >
                {item.name}
              </IntentPrefetchLink>
              {!ended && item.attendanceVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                  <BadgeCheck aria-hidden="true" className="size-3.5 shrink-0" />
                  Verified
                </span>
              ) : null}
              {won ? (
                <span className={`inline-flex min-w-0 items-center gap-1 text-xs font-semibold ${winnerTextClassName}`}>
                  <Trophy aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="max-w-[16rem] truncate">{fields.awardName || "Winner"}</span>
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink/50">
              <span className="whitespace-nowrap">{item.dateLabel}</span>
              <span aria-hidden="true" className="text-ink/25">
                ·
              </span>
              <span className="truncate">{item.location}</span>
              {fields.devpostUrl ? (
                <>
                  <span aria-hidden="true" className="text-ink/25">
                    ·
                  </span>
                  <a
                    className={`inline-flex items-center gap-0.5 rounded-sm font-medium text-ink/75 underline-offset-4 hover:text-pine hover:underline ${myFocusRingClassName}`}
                    href={fields.devpostUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Project
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </a>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {ended ? (
            <button
              className={`mr-2 inline-flex min-h-8 items-center gap-1 rounded-sm text-sm font-semibold text-pine transition-colors hover:text-pine/75 ${myFocusRingClassName}`}
              onClick={markAttended}
              type="button"
            >
              <Check aria-hidden="true" className="size-4" />
              I went
            </button>
          ) : (
            <>
              {/* Spelled out rather than an icon on hover: hackers come here
                  looking for it after an organizer hands out a code. */}
              {canCheckIn ? (
                <button
                  aria-expanded={openForm === "checkin"}
                  className={`mr-2 inline-flex min-h-8 items-center gap-1 rounded-sm text-sm font-semibold text-pine transition-colors hover:text-pine/75 ${myFocusRingClassName}`}
                  onClick={toggleCheckin}
                  type="button"
                >
                  <KeyRound aria-hidden="true" className="size-4" />
                  Check in
                </button>
              ) : null}
              <IconTooltip label={fields.isPinned ? "Unpin from profile" : "Pin to profile"}>
                <button
                  aria-label={fields.isPinned ? `Unpin ${item.name} from your profile` : `Pin ${item.name} to your profile`}
                  aria-pressed={fields.isPinned}
                  className={`${myIconButtonClassName} ${fields.isPinned ? "text-pine hover:text-pine" : myRevealOnHoverClassName}`}
                  onClick={togglePinned}
                  type="button"
                >
                  <Pin aria-hidden="true" className={`size-4 ${fields.isPinned ? "fill-current" : ""}`} />
                </button>
              </IconTooltip>
              <IconTooltip label={won ? "Edit win" : "Log a win"}>
                <button
                  aria-expanded={openForm === "win"}
                  aria-label={won ? `Edit your win at ${item.name}` : `Log a win at ${item.name}`}
                  className={`${myIconButtonClassName} ${openForm === "win" ? "text-ink" : myRevealOnHoverClassName}`}
                  onClick={() => toggleForm("win")}
                  type="button"
                >
                  <Trophy aria-hidden="true" className="size-4" />
                </button>
              </IconTooltip>
              <IconTooltip label={fields.devpostUrl ? "Edit project link" : "Add project link"}>
                <button
                  aria-expanded={openForm === "link"}
                  aria-label={fields.devpostUrl ? `Edit the project link for ${item.name}` : `Add a project link for ${item.name}`}
                  className={`${myIconButtonClassName} ${openForm === "link" ? "text-ink" : myRevealOnHoverClassName}`}
                  onClick={() => toggleForm("link")}
                  type="button"
                >
                  <Link2 aria-hidden="true" className="size-4" />
                </button>
              </IconTooltip>
            </>
          )}
          <IconTooltip label="Remove">
            <RemoveHackathonControl
              className={`${myIconButtonClassName} ${myRevealOnHoverClassName}`}
              hackathonId={item.hackathonId}
              hackathonName={item.name}
              listLabel="Past"
              onRemove={() => setRemoved(true)}
              onRestore={() => setRemoved(false)}
            />
          </IconTooltip>
        </div>
      </div>

      {openForm === "win" ? (
        <form className="flex flex-wrap items-center gap-2 pb-4 sm:pl-12" onSubmit={submitWin}>
          <input
            aria-label="Prize or award you won"
            autoFocus
            className={`${myInputClassName} w-full sm:w-56`}
            maxLength={180}
            onChange={(event) => setAward(event.target.value)}
            placeholder="Prize won (e.g. Best AI Hack)"
            value={award}
          />
          <input
            aria-label="Devpost project link"
            className={`${myInputClassName} w-full sm:w-56`}
            onChange={(event) => setLink(event.target.value)}
            placeholder="Devpost link (optional)"
            type="url"
            value={link}
          />
          <button className={mySmallPrimaryButtonClassName} disabled={!award.trim()} type="submit">
            Save win
          </button>
          {won ? (
            <button className={mySmallSecondaryButtonClassName} onClick={removeWin} type="button">
              Remove win
            </button>
          ) : null}
          <button className={mySmallGhostButtonClassName} onClick={() => setOpenForm(null)} type="button">
            Cancel
          </button>
        </form>
      ) : null}

      {openForm === "checkin" ? (
        <form className="pb-4 sm:pl-12" onSubmit={submitCheckin}>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-describedby={checkinError ? `checkin-error-${item.userHackathonId}` : undefined}
              aria-label={`Check-in code for ${item.name}`}
              autoFocus
              className={`${myInputClassName} w-36 font-mono uppercase tracking-widest`}
              maxLength={20}
              onChange={(event) => setCheckinCode(event.target.value.toUpperCase())}
              placeholder="CODE"
              value={checkinCode}
            />
            <button className={mySmallPrimaryButtonClassName} disabled={checkinPending || !checkinCode.trim()} type="submit">
              {checkinPending ? "Checking…" : "Check in"}
            </button>
            <button className={mySmallGhostButtonClassName} onClick={() => setOpenForm(null)} type="button">
              Cancel
            </button>
            <span className="text-xs text-ink/55">The code the organizers shared at the event.</span>
          </div>
          {checkinError ? (
            <p className="mt-2 text-sm text-danger" id={`checkin-error-${item.userHackathonId}`} role="alert">
              {checkinError}
            </p>
          ) : null}
        </form>
      ) : null}

      {openForm === "link" ? (
        <form className="flex flex-wrap items-center gap-2 pb-4 sm:pl-12" onSubmit={submitLink}>
          <input
            aria-label="Devpost project link"
            autoFocus
            className={`${myInputClassName} w-full sm:w-80`}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://devpost.com/software/your-project"
            type="url"
            value={link}
          />
          <button className={mySmallPrimaryButtonClassName} type="submit">
            Save link
          </button>
          <button className={mySmallGhostButtonClassName} onClick={() => setOpenForm(null)} type="button">
            Cancel
          </button>
          {fields.devpostUrl ? (
            <span className="text-xs text-ink/55">Clear the field and save to remove the link.</span>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}
