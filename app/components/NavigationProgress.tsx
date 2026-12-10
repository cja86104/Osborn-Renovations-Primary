import { useFetchers, useNavigation } from "react-router";
import { isBusy } from "~/lib/navigation-busy";

/**
 * A thin line along the top of the screen from the moment a tap reaches the server until the answer arrives
 * (10 Dec 2026: on phones a wait looked like a tap that hadn't worked). Drawn in the brand accent on every area.
 */
export function NavigationProgress() {
  const navigation = useNavigation();
  const fetchers = useFetchers();
  if (!isBusy(navigation.state, fetchers.map((fetcher) => fetcher.state))) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading"
      data-navigation-progress
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[100] h-[3px] overflow-hidden"
    >
      <div className="navigation-progress-bar h-full bg-accent" />
    </div>
  );
}
