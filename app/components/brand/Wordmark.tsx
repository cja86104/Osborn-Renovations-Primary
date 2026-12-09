import { type Brand, wordmarkSource } from "~/lib/theme/wordmark";
import { cn } from "~/lib/utils";

const IMAGE_HEIGHT = { lg: "h-14 lg:h-16", md: "h-10 lg:h-12", sm: "h-8" } as const;
const TEXT_SIZE = { lg: "text-2xl lg:text-[32px]", md: "text-xl lg:text-2xl", sm: "text-lg" } as const;

/**
 * The company wordmark for the surface it sits on: the uploaded logo for that surface, or the company name set
 * in spaced serif capitals (role screens spec §6). Nothing installation-specific is drawn here.
 */
export function Wordmark({
  brand,
  surface,
  size,
  className,
}: {
  brand: Brand;
  surface: "dark" | "light";
  size: "lg" | "md" | "sm";
  className?: string;
}) {
  const source = wordmarkSource(brand, surface);
  if (source.kind === "image") {
    return <img data-wordmark="" src={source.src} alt={brand.name} className={cn("block w-auto max-w-full object-contain", IMAGE_HEIGHT[size], className)} />;
  }
  return (
    <span
      data-wordmark=""
      className={cn(
        "block max-w-full truncate font-heading leading-none tracking-[0.14em] uppercase",
        surface === "dark" ? "text-ink" : "text-brand",
        TEXT_SIZE[size],
        className,
      )}
    >
      {source.name}
    </span>
  );
}
