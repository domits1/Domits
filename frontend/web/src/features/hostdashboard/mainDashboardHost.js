import { Routes, Route, Navigate, useMatch, useLocation } from "react-router-dom";

import Pages from "./Pages2";
import HostDashboard from "./HostDashboard";
import HostCalendar from "./hostcalen/HostCalendar";
import HostReservations from "./HostReservations";
import HostMessagingPage from "./hostmessages/HostMessagingPage";
import HostReports from "./HostPayments";
import HostReviews from "../review/views/HostReviews";
import ReviewNotifications from "./notifications/ReviewNotifications";
import HostTasks from "./hosttasks/pages/HostTasks";
import HostOwners from "./hostowners/pages/HostOwners";
import OwnerManagementLayout from "./hostowners/pages/OwnerManagementLayout";
import HostOwnerStatements from "./hostowners/pages/HostOwnerStatements";
import HostOwnerDetail from "./hostowners/pages/HostOwnerDetail";
import HostDocuments from "./hostdocuments/pages/HostDocuments";
import HostFinanceTab from "./hostfinance/components/HostFinanceTab";
import HostListings from "./HostListings";
import WebsiteBuilderPage from "./website/WebsiteBuilderPage";
import WebsiteEditorPage from "./website/WebsiteEditorPage";
import WebsiteKpiDashboardPage from "./website/kpis/WebsiteKpiDashboardPage";
import MissedRevenueDashboardPage from "./hostinsights/missedrevenue/MissedRevenueDashboardPage";
import HostTeam from "./HostTeam";
import HostSettingsHub from "./hostsettings/pages/HostSettingsHub";
import HostSettingsPersonalData from "./hostsettings/pages/HostSettingsPersonalData";
import HostCommunicationPreferences from "./hostsettings/pages/HostCommunicationPreferences";
import HostSettingsCompany from "./hostsettings/pages/HostSettingsCompany";
import HostSettingsRatePlans from "./hostsettings/pages/HostSettingsRatePlans";
import HostSettingsCompliance from "./hostsettings/pages/HostSettingsCompliance";
import HostSettingsPrivacySecurity from "./hostsettings/pages/HostSettingsPrivacySecurity";
import HomeAutomationRoute from "./hosthomeautomation/views/HomeAutomationRoute";
import HostOnboardingHub from "./onboardinghub/pages/HostOnboardingHub";
import HostOnboardingEnterprise from "./onboardinghub/pages/HostOnboardingEnterprise";
import HostOnboardingGoLive from "./onboardinghub/pages/HostOnboardingGoLive";
import HostProperty from "./HostProperty";
import HostIntegrations from "./HostIntegrations";
import WhatsAppConnectCallback from "./WhatsAppConnectCallback";
import HostPriceLabs from "./hostpricelabs/views/HostPriceLabs";
import HostChannelDistribution from "./hostchanneldistribution/views/HostChannelDistribution";
import ConnectGuidePage from "./hostchanneldistribution/views/ConnectGuidePage";
import ChannexInternalRoute from "./hostchanneldistribution/components/ChannexInternalRoute";
import ChannexCertificationAdminPage from "./channexadmin/ChannexCertificationAdminPage";
import {
  CHANNEX_CERTIFICATION_ADMIN_ROUTE,
  CHANNEX_CERTIFICATION_LEGACY_ADMIN_ROUTE,
} from "./channexadmin/channexCertificationAccess";
import PropertyReviewPage from "./propertyreview/PropertyReviewPage";
import PropertyReviewDetailPage from "./propertyreview/detail/PropertyReviewDetailPage";
import { PROPERTY_REVIEW_ADMIN_ROUTE } from "./propertyreview/propertyReviewPaths";
import ReviewApprovalPage from "../review/views/ReviewApprovalPage";
import ReviewApprovalNavigation from "../review/components/ReviewApprovalNavigation";
import { REVIEW_APPROVAL_ADMIN_PATH } from "../review/navigation/reviewApprovalRoute";
import { BuilderProvider } from "../../context/propertyBuilderContext";
import OnboardingLayout from "../hostonboarding/OnboardingLayout";
import StepGuard from "../hostonboarding/hooks/StepGuard";
import AccommodationTypeView from "../hostonboarding/views/1_AccommodationTypeView";
import HouseTypeView from "../hostonboarding/views/2_HouseTypeView";
import BoatTypeView from "../hostonboarding/views/1b_BoatTypeView";
import CamperTypeView from "../hostonboarding/views/1c_CamperTypeView";
import AddressInputView from "../hostonboarding/views/3_AddressInputView";
import CapacityView from "../hostonboarding/views/4_PropertyCapacityView";
import AmenitiesView from "../hostonboarding/views/5_AmenitiesView";
import PropertyHouseRulesView from "../hostonboarding/views/6_PropertyHouseRulesView";
import PhotosView from "../hostonboarding/views/7_PropertyPhotosView";
import PropertyTitleView from "../hostonboarding/views/8_PropertyTitleView";
import PropertyDescriptionView from "../hostonboarding/views/9_PropertyDescriptionView";
import PropertyRateView from "../hostonboarding/views/10_PropertyRateView";
import PropertyAvailabilityView from "../hostonboarding/views/11_PropertyAvailabilityView";
import SummaryViewAndSubmit from "../hostonboarding/views/12_SummarySubmitView";
import RegistrationNumberView from "../../features/verification/hostverification/HostVerifyRegistrationNumber";
import HostReservationDetails from "./HostReservationDetails";
import HostSettingsEnterpriseRatePlan from "./hostsettings/pages/HostSettingsEnterpriseRatePlan";
import HostSettingsDirectBookingRatePlan from "./hostsettings/pages/HostSettingsDirectBookingRatePlan";
import HostSettingsDirectBookingWebsiteRatePlan from "./hostsettings/pages/HostSettingsDirectBookingWebsiteRatePlan";

function MainDashboardHost({ reviewAlerts = [], reviewAlertsLoading = false, reviewAlertsError = false }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const isReviewApproval = useMatch(REVIEW_APPROVAL_ADMIN_PATH);

  if (isReviewApproval) {
    return (
      <ReviewApprovalNavigation>
        {params.get("notifications") === "1" ? <ReviewNotifications />
          : <ReviewApprovalPage key={search} initialTab={params.get("tab")} reviewId={params.get("reviewId")} />}
      </ReviewApprovalNavigation>
    );
  }

  return (
    <div className="main-dashboard-guest">
      <div className="main-dashboard-sidebar">
        <Pages />
      </div>

      <div className="main-dashboard-content">
        <Routes>
          <Route index element={<HostDashboard />} />

          <Route
            path="hostonboarding/*"
            element={
              <BuilderProvider>
                <OnboardingLayout />
              </BuilderProvider>
            }>
            <Route index element={<AccommodationTypeView />} />

            <Route
              path="accommodation"
              element={
                <StepGuard step="type">
                  <HouseTypeView />
                </StepGuard>
              }
            />
            <Route
              path="boat"
              element={
                <StepGuard step="type">
                  <BoatTypeView />
                </StepGuard>
              }
            />
            <Route
              path="camper"
              element={
                <StepGuard step="type">
                  <CamperTypeView />
                </StepGuard>
              }
            />

            <Route path=":type/address" element={<AddressInputView />} />
            <Route path=":type/capacity" element={<CapacityView />} />
            <Route path=":type/amenities" element={<AmenitiesView />} />
            <Route path=":type/rules" element={<PropertyHouseRulesView />} />
            <Route path=":type/photos" element={<PhotosView />} />
            <Route path=":type/title" element={<PropertyTitleView />} />
            <Route path=":type/description" element={<PropertyDescriptionView />} />
            <Route path=":type/pricing" element={<PropertyRateView />} />
            <Route path=":type/availability" element={<PropertyAvailabilityView />} />

            <Route path="legal/registrationnumber" element={<RegistrationNumberView />} />
            <Route path="summary" element={<SummaryViewAndSubmit />} />

            <Route path="*" element={<Navigate to="/hostdashboard/hostonboarding" replace />} />
          </Route>

          <Route path="calendar-pricing" element={<HostCalendar />} />
          <Route path="calendar" element={<Navigate to="../calendar-pricing" replace />} />

          <Route path="reservations" element={<HostReservations />} />
          <Route path="messages/*" element={<HostMessagingPage />} />
          <Route path="integrations-marketplace" element={<HostIntegrations />} />
          <Route path="integrations-marketplace/whatsapp/callback" element={<WhatsAppConnectCallback />} />
          <Route path={CHANNEX_CERTIFICATION_ADMIN_ROUTE} element={<ChannexCertificationAdminPage />} />
          <Route
            path={CHANNEX_CERTIFICATION_LEGACY_ADMIN_ROUTE}
            element={<Navigate to={`../${CHANNEX_CERTIFICATION_ADMIN_ROUTE}`} replace />}
          />
          <Route path={PROPERTY_REVIEW_ADMIN_ROUTE} element={<PropertyReviewPage />} />
          <Route path={`${PROPERTY_REVIEW_ADMIN_ROUTE}/:propertyId`} element={<PropertyReviewDetailPage />} />
          <Route path="revenues" element={<HostReports />} />
          <Route path="reviews" element={<HostReviews key={params.get("reviewView")} initialView={params.get("reviewView") === "reviews" ? "reviews" : "host"} />} />
          <Route path="review-notifications" element={<ReviewNotifications alerts={reviewAlerts}
            loading={reviewAlertsLoading} error={reviewAlertsError} />} />

          <Route path="tasks" element={<HostTasks />} />
          <Route path="housekeeping" element={<Navigate to="../tasks" replace />} />

          <Route path="finance" element={<HostFinanceTab />} />
          <Route path="pricelabs" element={<HostPriceLabs />} />
          <Route
            path="distribution"
            element={
              <ChannexInternalRoute>
                <HostChannelDistribution />
              </ChannexInternalRoute>
            }
          />
          <Route
            path="distribution/guide/:platform"
            element={
              <ChannexInternalRoute>
                <ConnectGuidePage />
              </ChannexInternalRoute>
            }
          />
          <Route path="listings" element={<HostListings />} />
          <Route path="owners" element={<OwnerManagementLayout />}>
            <Route index element={<HostOwners />} />
            <Route path="statements" element={<HostOwnerStatements />} />
            <Route path="documents" element={<HostDocuments />} />
          </Route>
          <Route path="owners/:id" element={<HostOwnerDetail />} />
          <Route path="website" element={<WebsiteBuilderPage />} />
          <Route path="website/kpis" element={<WebsiteKpiDashboardPage />} />
          <Route path="website/:propertyId" element={<WebsiteEditorPage />} />
          <Route path="website-kpis" element={<Navigate to="../website/kpis" replace />} />
          <Route path="hostinsights/missed-revenue" element={<MissedRevenueDashboardPage />} />
          <Route path="property" element={<HostProperty />} />
          <Route path="settings" element={<HostSettingsHub />} />
          <Route path="settings/personal-data" element={<HostSettingsPersonalData />} />
          <Route path="settings/communication-preferences" element={<HostCommunicationPreferences />} />
          <Route path="settings/team" element={<HostTeam />} />
          <Route path="settings/company" element={<HostSettingsCompany />} />
          <Route path="settings/rate-plans" element={<HostSettingsRatePlans />} />
          <Route path="settings/rate-plans/enterprise" element={<HostSettingsEnterpriseRatePlan />} />
          <Route
            path="settings/rate-plans/direct-booking"
            element={<HostSettingsDirectBookingRatePlan />}
          />
          <Route
            path="settings/rate-plans/direct-booking-website"
            element={<HostSettingsDirectBookingWebsiteRatePlan />}
          />
          <Route path="settings/compliance" element={<HostSettingsCompliance />} />
          <Route path="settings/privacy-security" element={<HostSettingsPrivacySecurity />} />
          <Route path="settings/home-automation" element={<HomeAutomationRoute />} />
          <Route path="settings/home-automation/callback" element={<HomeAutomationRoute callback />} />
          <Route path="settings/onboarding" element={<HostOnboardingHub />} />
          <Route path="settings/onboarding/enterprise" element={<HostOnboardingEnterprise />} />
          <Route path="settings/onboarding/go-live" element={<HostOnboardingGoLive />} />

          <Route path="reservations/:id" element={<HostReservationDetails />} />
          <Route path="*" element={<Navigate to="/hostdashboard" replace />} />
        </Routes>
      </div>
    </div>
  );
}

export default MainDashboardHost;
