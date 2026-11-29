import Image from "next/image";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

/* Square logo for a My Hackathons row. Decorative: the hackathon's name is
   always printed beside it, so the image carries an empty alt. Falls back to
   the name's initials when the listing has no logo. */
export function HackathonThumb({ image, name, size = "md" }: { image: string | null; name: string; size?: "sm" | "md" }) {
  const box = size === "sm" ? "size-9 rounded-lg text-xs" : "size-11 rounded-xl text-sm";

  return (
    <div
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-ink/[0.04] font-semibold text-ink/45 ${box}`}
    >
      {image ? (
        <Image alt="" className="object-contain p-0.5" fill sizes={size === "sm" ? "36px" : "44px"} src={image} unoptimized />
      ) : (
        <span aria-hidden="true">{initials(name) || "HN"}</span>
      )}
    </div>
  );
}
