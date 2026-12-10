import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import "@testing-library/jest-dom";
import { Auth } from "aws-amplify";
import QRCode from "qrcode";
import HostSettingsPrivacySecurity from "../../features/hostdashboard/hostsettings/pages/HostSettingsPrivacySecurity";
import { LanguageContext } from "../../context/LanguageContext";

jest.mock("aws-amplify");

jest.mock("qrcode", () => ({
    toDataURL: jest.fn(),
}));

jest.mock("react-select-country-list", () => () => ({
    getLabels: () => ["Netherlands", "Germany"],
}));

const MOCK_COGNITO_USER = {
    username: "user-abc-123",
    attributes: {
        email: "host@example.com",
        given_name: "Jane",
        family_name: "Host",
        email_verified: true,
        phone_number_verified: false,
    },
};

const renderPage = () =>
    render(
        <LanguageContext.Provider value={{ language: "en" }}>
            <MemoryRouter>
                <HostSettingsPrivacySecurity />
            </MemoryRouter>
        </LanguageContext.Provider>
    );

describe("HostSettingsPrivacySecurity page", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, "error").mockImplementation(() => {});
        jest.spyOn(console, "warn").mockImplementation(() => {});
        globalThis.fetch = jest.fn();
        Auth.currentAuthenticatedUser.mockResolvedValue(MOCK_COGNITO_USER);
        Auth.getPreferredMFA.mockResolvedValue("NOMFA");
        Auth.changePassword.mockResolvedValue({});
        QRCode.toDataURL.mockResolvedValue("data:image/png;base64,QR");
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("renders the Authentication and Password sections without the PIN section", async () => {
        renderPage();

        expect(screen.getByRole("heading", { level: 1, name: "Privacy & Security" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2, name: "Authentication" })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { level: 2, name: "PIN" })).not.toBeInTheDocument();
        expect(screen.queryByText("Coming soon.")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Change Password" })).toBeInTheDocument();

        await waitFor(() => expect(screen.getByText("Active")).toBeInTheDocument());
    });

    test("shows the email status and the authenticator app row without the SMS row or its note", async () => {
        renderPage();

        await waitFor(() => expect(screen.getByText("Active")).toBeInTheDocument());
        expect(screen.getByText("Verified")).toBeInTheDocument();
        expect(screen.getByRole("group", { name: "Authenticator app" })).toBeInTheDocument();
        expect(screen.queryByText("SMS")).not.toBeInTheDocument();
        expect(screen.queryByText("Coming soon: SMS sign-in.")).not.toBeInTheDocument();
    });

    test("shows the error state for every visible row when the whole profile fetch fails", async () => {
        Auth.currentAuthenticatedUser.mockRejectedValue(new Error("Not signed in"));
        renderPage();

        await waitFor(() =>
            expect(screen.getByText("We couldn't load your authentication status. Please refresh the page.")).toBeInTheDocument()
        );
        expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    });

    test("keeps the email status and shows the error text when only the MFA lookup fails", async () => {
        Auth.getPreferredMFA.mockRejectedValue(new Error("MFA lookup failed"));
        renderPage();

        await waitFor(() => expect(screen.getByText("Active")).toBeInTheDocument());
        expect(screen.getByText("Verified")).toBeInTheDocument();
        expect(screen.getAllByText("Unavailable")).toHaveLength(1);
        expect(screen.getByText("We couldn't load your authentication status. Please refresh the page.")).toBeInTheDocument();
    });

    test(
        "the password form still submits through the shared hook",
        async () => {
            renderPage();

            await waitFor(() => expect(screen.getByText("Active")).toBeInTheDocument());
            await userEvent.click(screen.getByRole("button", { name: "Change Password" }));
            await userEvent.type(screen.getByLabelText("Current password"), "old-password");
            await userEvent.type(screen.getByLabelText("New password"), "new-password1");
            await userEvent.type(screen.getByLabelText("Confirm new password"), "new-password1");
            await userEvent.click(screen.getByRole("button", { name: "Save password" }));

            await waitFor(() => expect(Auth.changePassword).toHaveBeenCalledWith(MOCK_COGNITO_USER, "old-password", "new-password1"));
        },
        15000
    );

    test(
        "a host sets up the authenticator app and the row turns Active",
        async () => {
            let totpPreferred = false;
            Auth.getPreferredMFA.mockImplementation(async () => (totpPreferred ? "SOFTWARE_TOKEN_MFA" : "NOMFA"));
            Auth.setupTOTP.mockResolvedValue("JBSWY3DPEHPK3PXP");
            Auth.verifyTotpToken.mockResolvedValue({ Status: "SUCCESS" });
            Auth.setPreferredMFA.mockImplementation(async () => {
                totpPreferred = true;
                return "SUCCESS";
            });
            renderPage();

            const authenticatorRow = await screen.findByRole("group", { name: "Authenticator app" });
            expect(within(authenticatorRow).getByText("Inactive")).toBeInTheDocument();

            await userEvent.click(screen.getByRole("button", { name: "Set up" }));
            expect(await screen.findByRole("img", { name: /QR code/ })).toHaveAttribute("src", "data:image/png;base64,QR");
            expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();

            await userEvent.type(screen.getByLabelText("6-digit code"), "123456");
            await userEvent.click(screen.getByRole("button", { name: "Verify" }));

            await waitFor(() => expect(within(authenticatorRow).getByText("Active")).toBeInTheDocument());
            expect(Auth.setupTOTP).toHaveBeenCalledWith(MOCK_COGNITO_USER);
            expect(Auth.verifyTotpToken).toHaveBeenCalledWith(MOCK_COGNITO_USER, "123456");
            expect(Auth.setPreferredMFA).toHaveBeenCalledWith(MOCK_COGNITO_USER, "TOTP");
            expect(screen.getByText(/Your authenticator app is on/)).toBeInTheDocument();
            expect(screen.queryByRole("img", { name: /QR code/ })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Set up" })).not.toBeInTheDocument();
        },
        15000
    );

    test(
        "a host turns off the authenticator app after confirming and the row turns Inactive",
        async () => {
            let totpPreferred = true;
            Auth.getPreferredMFA.mockImplementation(async () => (totpPreferred ? "SOFTWARE_TOKEN_MFA" : "NOMFA"));
            Auth.setPreferredMFA.mockImplementation(async (_user, method) => {
                totpPreferred = method !== "NOMFA";
                return "SUCCESS";
            });
            renderPage();

            const authenticatorRow = await screen.findByRole("group", { name: "Authenticator app" });
            expect(await within(authenticatorRow).findByText("Active")).toBeInTheDocument();

            await userEvent.click(within(authenticatorRow).getByRole("button", { name: "Turn off" }));
            expect(screen.getByText("Turn off the authenticator app?")).toBeInTheDocument();
            expect(Auth.setPreferredMFA).not.toHaveBeenCalled();

            await userEvent.click(screen.getByRole("button", { name: "Turn off" }));

            expect(await within(authenticatorRow).findByText("Inactive")).toBeInTheDocument();
            expect(Auth.setPreferredMFA).toHaveBeenCalledWith(MOCK_COGNITO_USER, "NOMFA");
            expect(screen.getByText("Your authenticator app is turned off.")).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Set up" })).not.toBeInTheDocument();
        },
        15000
    );
});
