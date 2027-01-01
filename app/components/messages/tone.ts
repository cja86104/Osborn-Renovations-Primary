/** How messages look on the dark portals and on the daylight field screens (locked mockups Homeowner and CrewThread). */
export type Tone = "dark" | "daylight";

export const SIZES = {
  dark: { name: "text-[13px]", body: "text-base leading-normal", link: "text-[15px]", box: "min-h-[74px] text-base leading-[1.45]", attach: "min-h-12 text-[15px] font-medium", send: "message-cut min-h-12 px-8 text-base" },
  daylight: { name: "text-sm", body: "text-[17px] leading-[1.45]", link: "text-base", box: "min-h-[78px] text-[17px] leading-[1.4]", attach: "min-h-14 text-base font-semibold", send: "min-h-14 flex-1 text-[19px]" },
} as const satisfies Record<Tone, Record<string, string>>;
