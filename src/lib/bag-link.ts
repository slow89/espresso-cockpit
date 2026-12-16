import { z } from "zod";

function lanAddress(host: string) {
  return (
    z.ipv4().safeParse(host).success && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  );
}

export function bagBookmark(localIp: string | undefined) {
  return localIp && lanAddress(localIp) ? `http://${localIp}:3000/?bags=true` : null;
}

export function bookmarkGateway(page: Pick<Location, "protocol" | "hostname" | "search">) {
  if (
    page.protocol !== "http:" ||
    !lanAddress(page.hostname) ||
    new URLSearchParams(page.search).get("bags") !== "true"
  )
    return null;
  return `http://${page.hostname}:8080`;
}
