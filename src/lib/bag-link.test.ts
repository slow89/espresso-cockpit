import { expect, it } from "vitest";
import { bagBookmark, bookmarkGateway } from "./bag-link";

it("keeps a LAN bookmark on the same Bridge across skin port redirects", () => {
  expect(bagBookmark("192.168.1.20")).toBe("http://192.168.1.20:3000/?bags=true");
  expect(bookmarkGateway(new URL("http://192.168.1.20:43123/?bags=true"))).toBe(
    "http://192.168.1.20:8080",
  );
});

it("never shares credentials, query parameters, loopback or arbitrary hosts", () => {
  for (const host of [
    undefined,
    "",
    "127.0.0.1",
    "10.0.0.1@other",
    "10.0.0.1/?key=a",
    "10.0.0.900",
    "8.8.8.8",
  ]) {
    expect(bagBookmark(host)).toBeNull();
  }
});
