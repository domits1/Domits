import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NotReadyNotice, SettingUpNotice } from "./DistributionNotices";

const ITEMS = [
  { text: "Add the address", href: "/hostdashboard/property?ID=p1" },
  { text: "Add a price", href: "/hostdashboard/property?ID=p1" },
];

describe("NotReadyNotice", () => {
  test("lists what is missing, one line each", () => {
    render(<NotReadyNotice items={ITEMS} />, { wrapper: MemoryRouter });

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Add the address", "Add a price"]);
  });

  test("each line is a link to where the host fixes it", () => {
    render(<NotReadyNotice items={ITEMS} />, { wrapper: MemoryRouter });

    expect(screen.getByRole("link", { name: "Add the address" })).toHaveAttribute(
      "href",
      "/hostdashboard/property?ID=p1"
    );
  });

  test("clicking a line opens that page in the same tab", async () => {
    render(
      <MemoryRouter initialEntries={["/hostdashboard/distribution"]}>
        <Routes>
          <Route path="/hostdashboard/distribution" element={<NotReadyNotice items={ITEMS} />} />
          <Route path="/hostdashboard/property" element={<p>Listing editor</p>} />
        </Routes>
      </MemoryRouter>
    );

    await userEvent.setup().click(screen.getByRole("link", { name: "Add a price" }));

    expect(screen.getByText("Listing editor")).toBeInTheDocument();
  });
});

describe("SettingUpNotice", () => {
  test("says the listing is being set up, as a status sentence", () => {
    render(<SettingUpNotice onRetry={jest.fn()} />);

    expect(screen.getByRole("status")).toHaveTextContent("Setting up your listing…");
  });

  test("Retry asks the caller to turn it on again, once per click", async () => {
    const onRetry = jest.fn();
    render(<SettingUpNotice onRetry={onRetry} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  test("Retry is disabled while busy", async () => {
    const onRetry = jest.fn();
    render(<SettingUpNotice onRetry={onRetry} busy />);

    expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).not.toHaveBeenCalled();
  });
});
