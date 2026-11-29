import type { HackathonCardData } from "@/components/hackathon-card";
import type { RegionPresetId } from "@/lib/hackathons/region-presets";

/* The hand-picked hackathons the landing page's catalog demo shows
   (components/landing/catalog-demo.tsx). The cards are a frozen copy of their
   catalog entries, taken Nov 29 2026, so the landing page needs no database
   and stays fully static, and a pick stays in the demo after its event ends.
   The flip side is that nothing here updates on its own: to change the
   lineup or refresh a card, copy the new values from the catalog file
   (/api/hackathons/catalog, plus /descriptions and /votes).

   The vote totals are made up for the demo (the real ones were all 0): random
   picks between 1,000 and 4,000, except the card the cursor upvotes, which
   sits at 2,349 so its click visibly ticks the score from 2.3k to 2.4k.

   `cards` is the unfiltered grid; `region` is what the demo cursor's click on
   that region tab shows. The cursor upvotes the first region card. Both lists
   are in date order, as the real catalog sorts them. */
export type LandingDemoData = {
  cards: HackathonCardData[];
  region: { id: RegionPresetId; cards: HackathonCardData[] };
};

const awsMspAiHackathon: HackathonCardData = {
  id: "ec9d88e8-9954-4f59-a7ec-da845c2b060e",
  slug: "aws-msp-ai-hackathon",
  name: "AWS MSP AI Hackathon",
  date: "Nov 2-Dec 11, 2026",
  startsAt: "2026-11-02T00:00:00.000Z",
  endsAt: "2026-12-11T00:00:00.000Z",
  format: "online",
  location: "Online",
  image: "https://d112y698adiu2z.cloudfront.net/photos/production/challenge_thumbnails/005/715/013/datas/original.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs83ksBbbSIC5Zmo9RK7N1YLqPQrphagSVfJynb",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8YQd09P3x8HRB3DUyZLJOVKE4pmt6GTwWuQ7h",
  source: {
    type: "devpost",
    label: "Devpost",
  },
  description: "Build the AI-First MSP: Run smarter, Deliver more",
  upvotes: 2489,
  downvotes: 0,
};

const redditSGameOfTheDayHackathon: HackathonCardData = {
  id: "96768faf-51c8-47ae-b421-948aa6ae2dd6",
  slug: "reddit-s-game-of-the-day-hackathon",
  name: "Reddit’s Game of the Day Hackathon",
  date: "Nov 11-Dec 8, 2026",
  startsAt: "2026-11-11T00:00:00.000Z",
  endsAt: "2026-12-08T00:00:00.000Z",
  format: "online",
  location: "Online",
  image: "https://d112y698adiu2z.cloudfront.net/photos/production/challenge_thumbnails/005/533/494/datas/original.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8ml6eQd4MDNF3BHPbR12rQvUJT67OfkmE4ViS",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs85D5mHpfQAa43RZdEsgSLYnxXlV2Fy0bPMzCo",
  source: {
    type: "devpost",
    label: "Devpost",
  },
  description: "Join Reddit to build incredible daily games!",
  upvotes: 1087,
  downvotes: 0,
};

const cloud9XJetbrainsSkySTheLimitHackathon2026: HackathonCardData = {
  id: "98c466db-601d-4c28-a506-ee7cb0069b18",
  slug: "cloud9-x-jetbrains-sky-s-the-limit-hackathon-2026",
  name: "Cloud9 x JetBrains: Sky's The Limit Hackathon 2026",
  date: "Nov 17, 2026-Jan 12, 2027",
  startsAt: "2026-11-17T00:00:00.000Z",
  endsAt: "2027-01-12T00:00:00.000Z",
  format: "online",
  location: "Online",
  image: "https://d112y698adiu2z.cloudfront.net/photos/production/challenge_thumbnails/005/636/541/datas/original.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8MZR1MyEOJRo2w4kZpryXP6387ztLuNbHcqvV",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8oX246tkl45hyERxGdZ2L8KWr9ikHDsbTvS1w",
  source: {
    type: "devpost",
    label: "Devpost",
  },
  description: "Scout smarter. Draft sharper. Build with JetBrains.",
  upvotes: 2237,
  downvotes: 0,
};

const grokBotHackathonTorontoNovember: HackathonCardData = {
  id: "73fb0d57-c2fa-4369-9ea2-ce6a1617f53b",
  slug: "grok-bot-hackathon-toronto-november",
  name: "Grok Bot Hackathon Toronto - November",
  date: "Nov 30, 2026",
  startsAt: "2026-11-30T00:00:00.000Z",
  endsAt: "2026-11-30T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Toronto, Ontario",
  image: "https://images.lumacdn.com/cdn-cgi/image/width=1200,quality=80,fit=scale-down,anim=false/uploads/go/88559c0b-68a4-4967-98e5-4e6a67bdfb72.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8cMn691NhjmfxD9QEMTWCwraKdci60ZonPFs7",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8LGjZ4YoxjCnKTN4YO7PeXEq2SJf3FBopsgwU",
  source: {
    type: "luma",
    label: "Luma",
  },
  description: "The monthly Grok Bot meetup will feature two speakers, practical ways to automate everyday tasks, a hands-on hackathon, demos, and Q&A, with dinner and drinks provided. Hosted by Neerav and Jia with a volunteer team, the event will also offer Cursor credits; attendees should bring a laptop.",
  upvotes: 2349,
  downvotes: 0,
};

const grokBotBostonHackathon: HackathonCardData = {
  id: "891f330c-cbd7-4ca3-9fa6-6fd7aa872b38",
  slug: "grok-bot-boston-hackathon",
  name: "Grok Bot Boston Hackathon",
  date: "Dec 5, 2026",
  startsAt: "2026-12-05T00:00:00.000Z",
  endsAt: "2026-12-05T00:00:00.000Z",
  format: "in_person",
  country: "United States",
  location: "Boston, Massachusetts",
  image: "https://images.lumacdn.com/cdn-cgi/image/width=1200,quality=80,fit=scale-down,anim=false/uploads/f3/484e673f-b0b0-4e78-8043-d1d8962af9e4.jpg",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8nGlg40pmtrXVsNz1whbaT8GIQ42S5xDv7eAu",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8tAOrOsJ2dSgxpYbjXmcaTQGorRz57BKhqZ6O",
  source: {
    type: "cerebral_valley",
    label: "Cerebral Valley",
  },
  description: "Builders, engineers, designers, and construction professionals will develop AI agents to help Massachusetts public owners manage school and bridge projects, using real datasets and challenges. The top solutions will be presented to the agencies responsible for these critical infrastructure assets.",
  upvotes: 2102,
  downvotes: 0,
};

const agentsApisHackathonPostmanXAnthropic: HackathonCardData = {
  id: "a4c52bf3-3690-4e34-8d6f-68451b39c7e9",
  slug: "agents-apis-hackathon-postman-x-anthropic",
  name: "Agents & APIs Hackathon - Postman x Anthropic",
  date: "Jan 29, 2027",
  startsAt: "2027-01-29T00:00:00.000Z",
  endsAt: "2027-01-29T00:00:00.000Z",
  format: "in_person",
  country: "United States",
  location: "San Francisco, California",
  image: "https://images.lumacdn.com/cdn-cgi/image/width=1200,quality=80,fit=scale-down,anim=false/uploads/aj/58b9dd30-6290-4bc2-b492-bbc0594286f9.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8dsozbTMeWTOd7v3ksEyoamFCujrIfHz1nAD4",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8MrJoYFEOJRo2w4kZpryXP6387ztLuNbHcqvV",
  source: {
    type: "cerebral_valley",
    label: "Cerebral Valley",
  },
  description: "Anthropic and Postman will host a one-day hackathon where AI engineers, technical founders, and product teams build production-ready agents using Claude Code and Postman’s AI developer tools. Participants will get mentorship from company engineers, demo their work, and compete for $18,000 in cash prizes and Postman Team plans.",
  upvotes: 2679,
  downvotes: 0,
};

const hackaiTorontoStanhq: HackathonCardData = {
  id: "abd6ede1-6e3a-4b46-ae63-a2217157170f",
  slug: "hackai-toronto-stanhq",
  name: "HackAI Toronto",
  date: "Dec 4-6, 2026",
  startsAt: "2026-12-04T00:00:00.000Z",
  endsAt: "2026-12-06T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Toronto, Ontario",
  image: "https://images.lumacdn.com/cdn-cgi/image/width=1200,quality=80,fit=scale-down,anim=false/uploads/sc/5d64d38b-b414-44a2-9dd7-5f58055dfe46.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8kOXb4NIFBEdPn4yGWJR7Qm83vHgtTp5zfDlC",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8jvghGqUNsgdMfb9quomaQ105knPKx3YEV4wC",
  source: {
    type: "luma",
    label: "Luma",
  },
  description: "HackAI by Stan will bring 60 builders together for a weekend of hands-on AI innovation, challenging participants to create tools that help people reach new communities through existing connections. Attendees of all skill levels, ages 17+, will compete for $23,000 CAD in prizes, receive AI credits and all-weekend food and drinks, and may access hiring opportunities.",
  upvotes: 1707,
  downvotes: 0,
};

const hackCanada2027: HackathonCardData = {
  id: "277aab15-e0ab-4b9b-99e6-4325e88e1b1f",
  slug: "hack-canada-2027",
  name: "Hack Canada 2027",
  date: "Jan 8-10, 2027",
  startsAt: "2027-01-08T00:00:00.000Z",
  endsAt: "2027-01-10T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Toronto, Ontario",
  image: "https://mlhusercontent.com/backgrounds/events/01a1eb17-3f68-91c9-50ae-d0c0402dbc6e/hack-canada-2027_6b54138cb831_medium.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs83xj7j2SIC5Zmo9RK7N1YLqPQrphagSVfJynb",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8alt4xzmCLDs82uyIKvVPeQMA6p50mWlUngTh",
  source: {
    type: "mlh",
    label: "MLH",
  },
  description: "Hack Canada 2027 is a hackathon in Toronto.",
  upvotes: 3331,
  downvotes: 0,
};

const deltahacks: HackathonCardData = {
  id: "b2a1a05d-2fa2-4167-910a-08c3a09b9257",
  slug: "deltahacks",
  name: "DeltaHacks",
  date: "Jan 9-10, 2027",
  startsAt: "2027-01-09T00:00:00.000Z",
  endsAt: "2027-01-10T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Hamilton, Ontario",
  image: "https://mlhusercontent.com/backgrounds/events/019ec393-69be-a63b-04c3-db014796cd27/deltahacks-d5_8a3c8ea039cb_medium.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8NtMG3inPZumvA80Rc9nsBaSJjX3QOMrwd45b",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8IfD9UMRPCYbUB8um2nRZtj5a7yH9WNXGKil3",
  source: {
    type: "mlh",
    label: "MLH",
  },
  description: "DeltaHacks is your chance to learn directly from leading figures in tech. Here are just a few of the past keynote speakers we’ve invited to speak: Swipe, drag, or use the left and right arrow keys to change speakers.",
  upvotes: 3224,
  downvotes: 0,
};

const uofthacks: HackathonCardData = {
  id: "e65cfeb9-715e-4fdc-9db2-9710d6d2ce3b",
  slug: "uofthacks",
  name: "UofTHacks",
  date: "Jan 15-17, 2027",
  startsAt: "2027-01-15T00:00:00.000Z",
  endsAt: "2027-01-17T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Toronto, Ontario",
  image: "https://mlhusercontent.com/backgrounds/events/019ebdcf-0a9f-874f-6be7-bd6b1ec311be/uofthacks-99_f785a0760d8a_medium.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8RzhAUmeDN53b7RzdxekFT418tUAaSLHjl9in",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8WSQpv48YtQ703eG6POfNmS4dYnqIsuh9j5Ji",
  source: {
    type: "mlh",
    label: "MLH",
  },
  description: "UofTHacks is a hackathon in Toronto.",
  upvotes: 1973,
  downvotes: 0,
};

const nwhacks: HackathonCardData = {
  id: "d9e9dfee-42cb-4962-804b-74bde1809bd0",
  slug: "nwhacks",
  name: "nwHacks",
  date: "Jan 16-17, 2027",
  startsAt: "2027-01-16T00:00:00.000Z",
  endsAt: "2027-01-17T00:00:00.000Z",
  format: "in_person",
  country: "Canada",
  location: "Vancouver, British Columbia",
  image: "https://mlhusercontent.com/backgrounds/events/019ed5df-8f65-6d9c-3d59-c1ec15fbeff8/nwhacks-29_6e0bf0d3fa21_medium.png",
  imageThumbSmall: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8mBEGOR4MDNF3BHPbR12rQvUJT67OfkmE4ViS",
  imageThumbLarge: "https://gzy254v14e.ufs.sh/f/aDNO0wmCLDs8iP9t3lrCLFVRtJkwhqAzcMYK9NHPeSZ2u1nf",
  source: {
    type: "mlh",
    label: "MLH",
  },
  description: "Western Canada's Premier 24-Hour Hackathon",
  upvotes: 3652,
  downvotes: 0,
};

export const LANDING_DEMO = {
  cards: [
    awsMspAiHackathon,
    redditSGameOfTheDayHackathon,
    cloud9XJetbrainsSkySTheLimitHackathon2026,
    grokBotHackathonTorontoNovember,
    grokBotBostonHackathon,
    agentsApisHackathonPostmanXAnthropic,
  ],
  region: {
    id: "canada",
    cards: [grokBotHackathonTorontoNovember, hackaiTorontoStanhq, hackCanada2027, deltahacks, uofthacks, nwhacks],
  },
} satisfies LandingDemoData;
