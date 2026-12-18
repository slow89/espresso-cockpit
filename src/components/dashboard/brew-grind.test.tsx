import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BrewGrind } from "./brew-grind";

afterEach(() => vi.restoreAllMocks());

async function setup(response: Response) {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({ context: { grinderSetting: "2.3", beanBatchId: "keep-me" } }),
    )
    .mockResolvedValueOnce(response);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BrewGrind disabled={false} />
    </QueryClientProvider>,
  );
  const field = await screen.findByDisplayValue("2.3");
  return { fetch, field };
}

it("normalizes manual entries without sending a bag, machine or grinder command", async () => {
  const { fetch, field } = await setup(Response.json({ context: { grinderSetting: "3.0" } }));
  fireEvent.change(field, { target: { value: "2.34" } });
  fireEvent.blur(field);
  expect(screen.getByRole("alert")).toHaveTextContent("Use one decimal place");
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(field, { target: { value: "3" } });
  fireEvent.blur(field);
  await waitFor(() => expect(field).toHaveValue("3.0"));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toMatch(/\/api\/v1\/workflow$/);
  expect(fetch.mock.calls[1][1]).toMatchObject({
    method: "PUT",
    body: JSON.stringify({ context: { grinderSetting: "3.0" } }),
  });
});

it.each([405, 200])(
  "reports an unavailable or ignored grind write with status %i",
  async (status) => {
    const { field, fetch } = await setup(Response.json({ context: { grinderSetting: "2.3" } }));
    fetch.mockResolvedValueOnce(Response.json({ context: { grinderSetting: "2.3" } }, { status }));
    fireEvent.click(screen.getByRole("button", { name: "Increase grind" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Grind unverified");
    expect(field).toHaveValue("2.3");
    expect(field).toBeEnabled();
  },
);

it("keeps a manual entry when the write fails", async () => {
  const { field } = await setup(Response.json({}, { status: 503 }));
  fireEvent.change(field, { target: { value: "3.4" } });
  fireEvent.blur(field);
  expect(await screen.findByRole("alert")).toHaveTextContent("Grind unverified");
  expect(field).toHaveValue("3.4");
  expect(field).toBeEnabled();
});

it.each(["", "0.0", "fine"])(
  "does not decrement a newly read value of %j",
  async (grinderSetting) => {
    const { field, fetch } = await setup(Response.json({ context: { grinderSetting } }));
    fireEvent.click(screen.getByRole("button", { name: "Decrease grind" }));
    await waitFor(() => expect(field).toHaveValue(grinderSetting));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1]).toMatchObject({ cache: "no-store" });
  },
);
