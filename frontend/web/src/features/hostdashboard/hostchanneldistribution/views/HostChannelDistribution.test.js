import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import HostChannelDistribution from "./HostChannelDistribution";
import {
  connectChannex,
  disconnectChannex,
  getChannexStatus,
  getMappedProperties,
  getPropertyMappingRows,
  getSyncHistory,
} from "../services/channexDistributionService";

// Mutable so a test can model useFetchUser resolving the id after the first render.
let mockUserId = "user-1";
jest.mock("../../../../hooks/useFetchUser", () => ({ __esModule: true, default: () => mockUserId }));
jest.mock("../services/channexDistributionService");

const LISTINGS = [
  { property: { id: "property-1", title: "Canal house" } },
  { property: { id: "property-2", title: "Beach apartment" } },
];

// The view reads these flags from the service module at render time, so tests flip them on the
// mocked module. Both default to off, as in production.
const service = jest.requireMock("../services/channexDistributionService");

const NO_PROPERTIES_SENTENCE = "No properties are linked to Channex yet.";
const LOAD_ERROR_SENTENCE = "We couldn't load your properties.";
const HISTORY_ERROR_SENTENCE = "We couldn't load the sync history.";
const CONNECTION_ERROR_SENTENCE = "Something went wrong loading your Channex connection.";
const CONNECTED = { status: "CONNECTED", displayName: "Channex" };

const connect = () => getChannexStatus.mockResolvedValue(CONNECTED);
const renderConnected = () => {
  connect();
  return render(<HostChannelDistribution />);
};
const httpError = (message, status, responseBody) => Object.assign(new Error(message), { status, responseBody });
const channexNotFound = () => httpError("not found", 404, { errorCode: "CHANNEX_NOT_FOUND" });
const syncRecord = (id, overrides = {}) => ({
  id,
  syncType: "availability",
  status: "SUCCESS",
  overallSuccess: true,
  startedAt: 1758700000000,
  finishedAt: 1758700005000,
  warnings: [],
  errors: [],
  ...overrides,
});
const findCard = async (name) => (await screen.findByText(name)).closest(".chdist-card");
const expectAbsent = (...texts) => texts.forEach((text) => expect(screen.queryByText(text)).not.toBeInTheDocument());
const expectNoPropertyMessages = () => {
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expectAbsent(NO_PROPERTIES_SENTENCE, LOAD_ERROR_SENTENCE);
};
const settleAfterChannex = async ({ calls, loadingText }) => {
  await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
  await screen.findByText("Channex");
  await waitFor(() => expect(screen.queryByText(loadingText)).not.toBeInTheDocument());
};
const settleOn404 = async (loadingText) => {
  getSyncHistory.mockRejectedValue(channexNotFound());
  renderConnected();
  await settleAfterChannex({ calls: getSyncHistory, loadingText });
};
const expectFollowsPicker = async (card) => {
  renderConnected();

  expect(within(await findCard(card)).getByText("Property: Canal house")).toBeInTheDocument();
  await waitFor(() => expect(getSyncHistory).toHaveBeenCalledWith({ domitsPropertyId: "property-1" }));

  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "property-2" } });

  expect(within(await findCard(card)).getByText("Property: Beach apartment")).toBeInTheDocument();
  await waitFor(() => expect(getSyncHistory).toHaveBeenLastCalledWith({ domitsPropertyId: "property-2" }));
};
const expectSentenceWhileLoading = async (sentence) => {
  getSyncHistory.mockReturnValue(new Promise(() => {}));
  renderConnected();

  expect(await screen.findByText(sentence)).toBeInTheDocument();
};
const expectCardErrorSentences = async (...sentences) => {
  getSyncHistory.mockRejectedValue(httpError("boom", 500));
  renderConnected();

  const [first, ...others] = sentences;
  expect(await screen.findByText(first)).toBeInTheDocument();
  others.forEach((sentence) => expect(screen.getByText(sentence)).toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  expectAbsent(CONNECTION_ERROR_SENTENCE);
};
const expectNothingRequested = async ({ settled, hidden }) => {
  await screen.findByText(settled);
  expectAbsent(...hidden);
  expect(getSyncHistory).not.toHaveBeenCalled();
};

describe("HostChannelDistribution", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockUserId = "user-1";
    service.MOCK_PREVIEW_SECTIONS_ENABLED = false;
    jest.spyOn(console, "error").mockImplementation(() => {});
    getMappedProperties.mockResolvedValue(LISTINGS);
    getSyncHistory.mockResolvedValue({ items: [] });
    getPropertyMappingRows.mockResolvedValue([]);
  });

  afterEach(() => {
    service.MOCK_PREVIEW_SECTIONS_ENABLED = false;
  });

  test("promises nothing the host cannot use: no Coming soon cards and no channel-manager subtitle", async () => {
    getChannexStatus.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));

    render(<HostChannelDistribution />);
    await screen.findByText("No channel connected yet");

    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    expect(screen.queryByText("Room & rate mapping")).not.toBeInTheDocument();
    expect(screen.queryByText(/Connect your channel manager/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Connected channels" })).toBeInTheDocument();
  });

  test("treats a 403 as the normal not-connected state, not as an error", async () => {
    getChannexStatus.mockRejectedValue(httpError("forbidden", 403));

    render(<HostChannelDistribution />);

    expect(await screen.findByText("No channel connected yet")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(console.error).not.toHaveBeenCalled();
  });

  test("shows the error with a Retry button on a 500, and Retry fetches again", async () => {
    getChannexStatus.mockRejectedValueOnce(httpError("server exploded", 500));
    connect();

    render(<HostChannelDistribution />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(CONNECTION_ERROR_SENTENCE);
    expect(alert).not.toHaveTextContent("server exploded");
    expect(console.error).toHaveBeenCalledWith(expect.any(String), "server exploded");
    expect(screen.queryByText("No channel connected yet")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(getChannexStatus).toHaveBeenCalledTimes(2);
  });

  test("shows the same error block on a 401", async () => {
    getChannexStatus.mockRejectedValue(httpError("unauthorized", 401));

    render(<HostChannelDistribution />);

    expect(await screen.findByRole("alert")).toHaveTextContent(CONNECTION_ERROR_SENTENCE);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  describe("Property picker", () => {
    test("shows the picker on real data with the first property selected", async () => {
      renderConnected();

      const picker = await screen.findByRole("combobox");
      expect(picker).toHaveValue("property-1");
      expect(within(picker).getByRole("option", { name: "Beach apartment" })).toBeInTheDocument();

      fireEvent.change(picker, { target: { value: "property-2" } });

      expect(picker).toHaveValue("property-2");
    });

    test("shows a loading sentence while the properties load", async () => {
      getMappedProperties.mockReturnValue(new Promise(() => {}));

      renderConnected();

      expect(await screen.findByText("Loading your properties…")).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });

    test("shows a sentence and no picker when no property is linked", async () => {
      getMappedProperties.mockResolvedValue([]);

      renderConnected();

      expect(await screen.findByText(NO_PROPERTIES_SENTENCE)).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });

    test("selects a single property silently, with no picker and no sentence", async () => {
      getMappedProperties.mockResolvedValue([LISTINGS[0]]);

      renderConnected();

      await settleAfterChannex({ calls: getMappedProperties, loadingText: "Loading your properties…" });
      expectNoPropertyMessages();
    });

    test.each(["CHANNEX_NOT_CONNECTED", "CHANNEX_RECONNECT_REQUIRED"])(
      "shows no picker and no sentence on a 409 (%s), because the status card already explains it",
      async (errorCode) => {
        getChannexStatus.mockResolvedValue({ status: "RECONNECT_REQUIRED", displayName: "Channex" });
        getMappedProperties.mockRejectedValue(httpError("conflict", 409, { errorCode }));

        render(<HostChannelDistribution />);

        await settleAfterChannex({ calls: getMappedProperties, loadingText: "Loading your properties…" });
        expectNoPropertyMessages();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      }
    );

    test("shows the error sentence when the properties fail to load", async () => {
      getMappedProperties.mockRejectedValue(httpError("boom", 500));

      renderConnected();

      expect(await screen.findByText(LOAD_ERROR_SENTENCE)).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });

    test.each([
      {
        label: "not connected",
        status: () => Promise.resolve({ status: "NOT_CONNECTED" }),
        settled: "No channel connected yet",
      },
      {
        label: "outside the allowlist",
        status: () => Promise.reject(httpError("forbidden", 403)),
        settled: "No channel connected yet",
      },
    ])("makes no property request when the host is $label", async ({ status, settled }) => {
      getChannexStatus.mockImplementation(status);

      render(<HostChannelDistribution />);

      await screen.findByText(settled);
      expect(getMappedProperties).not.toHaveBeenCalled();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    });
  });

  test("requests the status once and does not refetch when the user id resolves after the first render", async () => {
    mockUserId = null;
    connect();

    const { rerender } = render(<HostChannelDistribution />);
    await screen.findByText("Channex");

    mockUserId = "user-1";
    rerender(<HostChannelDistribution />);
    await screen.findByText("Channex");

    expect(getChannexStatus).toHaveBeenCalledTimes(1);
    expect(getChannexStatus).toHaveBeenCalledWith();
  });

  describe("Last sync card", () => {
    test("is shown with the preview flag off, for the first property, and follows the picker", async () => {
      await expectFollowsPicker("Last sync");
    });

    test("sends one request per property, shared by the Last sync and the Sync history cards", async () => {
      renderConnected();

      await findCard("Last sync");
      await findCard("Sync history");
      await waitFor(() => expect(getSyncHistory).toHaveBeenCalledTimes(1));

      fireEvent.change(await screen.findByRole("combobox"), { target: { value: "property-2" } });

      await waitFor(() => expect(getSyncHistory).toHaveBeenCalledTimes(2));
      expect(getSyncHistory).toHaveBeenLastCalledWith({ domitsPropertyId: "property-2" });
    });

    test("names the only property when there is no picker", async () => {
      getMappedProperties.mockResolvedValue([LISTINGS[0]]);

      renderConnected();

      expect(within(await findCard("Last sync")).getByText("Property: Canal house")).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      expect(getSyncHistory).toHaveBeenCalledWith({ domitsPropertyId: "property-1" });
    });

    test("shows the outcome sentence of the newest sync, which is the first history row", async () => {
      getSyncHistory.mockResolvedValue({
        items: [syncRecord("new", { overallSuccess: false, status: "FAILED", errors: [{}] }), syncRecord("old")],
      });

      renderConnected();

      expect(await screen.findByText(/^Last sync failed on /)).toBeInTheDocument();
      expect(screen.queryByText(/^Last sync succeeded on /)).not.toBeInTheDocument();
    });

    test("shows a loading sentence while the last sync loads", async () => {
      await expectSentenceWhileLoading("Loading the last sync…");
    });

    test("says no sync has run when the property has no evidence", async () => {
      renderConnected();

      expect(await screen.findByText("No sync has run for this property yet.")).toBeInTheDocument();
    });

    test("shows a sentence on each card, not the page-wide error, when the history cannot be loaded", async () => {
      await expectCardErrorSentences("We couldn't load the last sync.", HISTORY_ERROR_SENTENCE);
    });

    test("shows neither card on a 404 CHANNEX_NOT_FOUND, because the status card covers it", async () => {
      await settleOn404("Loading the last sync…");

      expectAbsent("Last sync", "Sync history", /Property: /);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    test("is not shown, and nothing is requested, when no property is linked", async () => {
      getMappedProperties.mockResolvedValue([]);
      renderConnected();

      await expectNothingRequested({ settled: NO_PROPERTIES_SENTENCE, hidden: ["Last sync"] });
    });

    test("is not shown, and nothing is requested, when Channex is not connected", async () => {
      getChannexStatus.mockResolvedValue({ status: "NOT_CONNECTED" });
      render(<HostChannelDistribution />);

      await expectNothingRequested({ settled: "No channel connected yet", hidden: ["Last sync"] });
    });
  });

  describe("Sync history card", () => {
    test("is shown for the first property next to the Last sync card, and follows the picker", async () => {
      await expectFollowsPicker("Sync history");
    });

    test("replaces the Sync health placeholder, in every state", async () => {
      getChannexStatus.mockResolvedValue({ status: "NOT_CONNECTED" });

      render(<HostChannelDistribution />);

      await screen.findByText("No channel connected yet");
      expectAbsent("Sync health", "Sync history");
    });

    test("lists the syncs of the property with their kind and outcome", async () => {
      getSyncHistory.mockResolvedValue({
        items: [
          syncRecord("new", {
            syncType: "certification_full",
            status: "FAILED",
            overallSuccess: false,
            errors: [{}, {}],
          }),
          syncRecord("old"),
        ],
      });

      renderConnected();

      const items = await within(await findCard("Sync history")).findAllByRole("listitem");
      expect(items).toHaveLength(2);
      expect(within(items[0]).getByText("Full sync")).toBeInTheDocument();
      expect(within(items[0]).getByText("Failed")).toBeInTheDocument();
      expect(within(items[0]).getByText("2 errors")).toBeInTheDocument();
      expect(within(items[1]).getByText("Availability")).toBeInTheDocument();
      expect(within(items[1]).getByText("Synced")).toBeInTheDocument();
    });

    test("shows a loading sentence while the history loads", async () => {
      await expectSentenceWhileLoading("Loading the sync history…");
    });

    test("says there are no syncs yet when the property has none", async () => {
      renderConnected();

      expect(await screen.findByText("No syncs yet for this property.")).toBeInTheDocument();
    });

    test("shows a sentence on the card, not the page-wide error, when the history cannot be loaded", async () => {
      await expectCardErrorSentences(HISTORY_ERROR_SENTENCE);
    });

    test("shows no card on a 404 CHANNEX_NOT_FOUND, because the status card covers it", async () => {
      await settleOn404("Loading the sync history…");

      expectAbsent("Sync history", HISTORY_ERROR_SENTENCE);
    });

    test("is not shown, and nothing is requested, when no property is linked", async () => {
      getMappedProperties.mockResolvedValue([]);
      renderConnected();

      await expectNothingRequested({ settled: NO_PROPERTIES_SENTENCE, hidden: ["Sync history"] });
    });

    test("is not shown, and nothing is requested, when Channex is not connected", async () => {
      getChannexStatus.mockResolvedValue({ status: "NOT_CONNECTED" });
      render(<HostChannelDistribution />);

      await expectNothingRequested({ settled: "No channel connected yet", hidden: [] });
    });
  });

  // The Property mapping table still runs on mock data: it stays out of the tab, and its mock
  // function is never called, unless MOCK_PREVIEW_SECTIONS_ENABLED is on.
  test("with the preview flag off, renders no Property mapping and does not call its mock", async () => {
    renderConnected();

    await screen.findByRole("combobox");
    expect(screen.queryByText("Property mapping")).not.toBeInTheDocument();
    expect(getPropertyMappingRows).not.toHaveBeenCalled();
  });

  describe("Property mapping section", () => {
    beforeEach(() => {
      service.MOCK_PREVIEW_SECTIONS_ENABLED = true;
    });

    test.each(["CONNECTED", "RECONNECT_REQUIRED", "VALIDATION_FAILED", "DISCONNECTED"])(
      "is shown and loads its rows for %s",
      async (status) => {
        getChannexStatus.mockResolvedValue({ status, displayName: "Channex" });

        render(<HostChannelDistribution />);

        expect(await screen.findByText("Property mapping")).toBeInTheDocument();
        await waitFor(() => expect(getPropertyMappingRows).toHaveBeenCalledTimes(1));
      }
    );

    // Nothing is confirmed to map against mid-validation, and without a connection there is no mapping.
    test.each([
      ["PENDING_PROVIDER_VALIDATION", "Validating…"],
      ["NOT_CONNECTED", "No channel connected yet"],
    ])("is hidden and its rows are not requested for %s", async (status, settledText) => {
      getChannexStatus.mockResolvedValue({ status, displayName: "Channex" });

      render(<HostChannelDistribution />);

      await screen.findByText(settledText);
      expect(screen.queryByText("Property mapping")).not.toBeInTheDocument();
      expect(getPropertyMappingRows).not.toHaveBeenCalled();
    });

    test("is hidden when the status request fails", async () => {
      getChannexStatus.mockRejectedValue(httpError("server exploded", 500));

      render(<HostChannelDistribution />);

      await screen.findByRole("alert");
      expect(screen.queryByText("Property mapping")).not.toBeInTheDocument();
      expect(getPropertyMappingRows).not.toHaveBeenCalled();
    });
  });

  // The modals only open while MOCK_CONNECT_FLOW_ENABLED is true, so these flip it on the mocked
  // service module. The view reads the export at render time, so the assignment takes effect.
  describe("refetches the status after a modal succeeds", () => {
    beforeEach(() => {
      service.MOCK_CONNECT_FLOW_ENABLED = true;
    });

    afterEach(() => {
      service.MOCK_CONNECT_FLOW_ENABLED = false;
    });

    test("Manage > Disconnect > confirm closes the modal and fetches the status a second time", async () => {
      const user = userEvent.setup();
      getChannexStatus
        .mockResolvedValueOnce(CONNECTED)
        .mockResolvedValueOnce({ status: "DISCONNECTED", displayName: "Channex", reason: "Disconnected in Domits." });
      disconnectChannex.mockResolvedValue({ disconnected: true });

      render(<HostChannelDistribution />);

      await user.click(await screen.findByRole("button", { name: "Manage" }));
      await user.click(screen.getByRole("button", { name: "Disconnect" }));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disconnect" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(disconnectChannex).toHaveBeenCalledTimes(1);
      expect(getChannexStatus).toHaveBeenCalledTimes(2);
      expect(await screen.findByText("Reconnect needed")).toBeInTheDocument();
    });

    test("+ Add channel > connect closes the modal and fetches the status a second time", async () => {
      const user = userEvent.setup();
      getChannexStatus.mockResolvedValueOnce({ status: "NOT_CONNECTED" }).mockResolvedValueOnce(CONNECTED);
      connectChannex.mockResolvedValue({ connected: true });

      render(<HostChannelDistribution />);

      const addButton = await screen.findByRole("button", { name: "+ Add channel" });
      await waitFor(() => expect(addButton).toBeEnabled());
      await user.click(addButton);
      await user.type(screen.getByLabelText("Channex API key"), "some-key");
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Connect" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(connectChannex).toHaveBeenCalledTimes(1);
      expect(getChannexStatus).toHaveBeenCalledTimes(2);
      expect(await screen.findByText("Connected")).toBeInTheDocument();
    });
  });
});
