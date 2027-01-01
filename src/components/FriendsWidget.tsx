// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useRef } from "react";
import { useIsPresent } from "motion/react";
import { nextService } from "../friendsModel";
import { useInput } from "../input";
import { DiscordWidget } from "./DiscordWidget";
import { FriendServiceIcons, useFriendServices, useServiceChange } from "./FriendServices";
import { SteamFriendsWidget } from "./SteamFriendsWidget";

type LeaveCenter = (action: () => void, restore?: boolean, showMain?: boolean) => void;

/** Friends, expanded: the page of the service the card was showing. LT and RT change it here too. */
export function FriendsWidget({ back, leave, priority }: { back: () => void; leave: LeaveCenter; priority: number }) {
  const icons = useRef<HTMLDivElement>(null);
  const present = useIsPresent();
  const { services, service, choose } = useFriendServices();
  const several = services.length > 1;
  // Just above the page, which keeps every other button: the activities and the keyboard of a chat come first.
  useInput((action) => {
    if (action !== "lt" && action !== "rt") return false;
    const next = nextService(services, service, action === "lt" ? -1 : 1);
    return next ? choose(next.id) : "edge";
  }, priority + .1, present && several);
  useServiceChange(icons, service, services.length);
  const sources = several ? <FriendServiceIcons page host={icons} services={services} service={service} choose={choose} /> : undefined;
  return service === "discord" ? <DiscordWidget back={back} leave={leave} priority={priority} sources={sources} />
    : <SteamFriendsWidget key={service} service={service} back={back} leave={leave} priority={priority} sources={sources} />;
}
