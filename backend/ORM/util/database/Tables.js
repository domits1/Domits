import { User_Table } from "../../models/User_Table.js";
import { Review_Alert_Work } from "../../models/Review_Alert_Work.js";
import { Amenities } from "../../models/Amenities.js";
import { Amenity_And_Category } from "../../models/Amenity_And_Category.js";
import { Amenity_Categories } from "../../models/Amenity_Categories.js";
import { Availability_Restrictions } from "../../models/Availability_Restrictions.js";
import { Booking } from "../../models/Booking.js";
import { Property_Test_Status } from "../../models/Property_Test_Status.js";
import { Faq } from "../../models/Faq.js";
import { EnterpriseRatePlan } from "../../models/EnterpriseRatePlan.js";
import { DirectBookingWebsiteRatePlan } from "../../models/DirectBookingWebsiteRatePlan.js";
import { General_Details } from "../../models/General_Details.js";
import { Guest_Favorite } from "../../models/Guest_Favorite.js";
import { Standalone_Site_Draft } from "../../models/Standalone_Site_Draft.js";
import { Standalone_Site_Event } from "../../models/Standalone_Site_Event.js";
import { Payment } from "../../models/Payment.js";
import { Property } from "../../models/Property.js";
import { Property_Amenity } from "../../models/Property_Amenity.js";
import { Property_Availability } from "../../models/Property_Availability.js";
import { Property_Availability_Restriction } from "../../models/Property_Availability_Restriction.js";
import { Property_Check_In } from "../../models/Property_Check_In.js";
import { Property_Draft } from "../../models/Property_Draft.js";
import { Property_General_Detail } from "../../models/Property_General_Detail.js";
import { Property_Image } from "../../models/Property_Image.js";
import { Property_Image_Legacy } from "../../models/Property_Image_Legacy.js";
import { Property_Image_Variant } from "../../models/Property_Image_Variant.js";
import { Property_Location } from "../../models/Property_Location.js";
import { Property_Pricing } from "../../models/Property_Pricing.js";
import { Property_Calendar_Override } from "../../models/Property_Calendar_Override.js";
import { Property_CustomRule } from "../../models/Property_CustomRule.js";
import { Property_Rule } from "../../models/Property_Rule.js";
import { Property_Technical_Details } from "../../models/Property_Technical_Details.js";
import { Property_Types } from "../../models/Property_Types.js";
import { Rules } from "../../models/Rules.js";
import { Property_Type } from "../../models/Property_Type.js";
import { Stripe_Connected_Accounts } from "../../models/Stripe_Connected_Accounts.js";
import { StripeAccountRecoveryAudit } from "../../models/StripeAccountRecoveryAudit.js";

import { UnifiedThread } from "../../models/unified/messaging/UnifiedThread.js";
import { UnifiedMessage } from "../../models/unified/messaging/UnifiedMessage.js";

import { ChannelIntegrationAccount } from "../../models/unified/integrations/ChannelIntegrationAccount.js";
import { ChannelIntegrationChannel } from "../../models/unified/integrations/ChannelIntegrationChannel.js";
import { ChannelIntegrationProperty } from "../../models/unified/integrations/ChannelIntegrationProperty.js";
import { ChannelIntegrationRatePlan } from "../../models/unified/integrations/ChannelIntegrationRatePlan.js";
import { ChannelIntegrationRoomType } from "../../models/unified/integrations/ChannelIntegrationRoomType.js";
import { ChannelReservationLink } from "../../models/unified/integrations/ChannelReservationLink.js";
import { GuestRiskAssessment } from "../../models/unified/integrations/GuestRiskAssessment.js";
import { ChannexBookingRevision } from "../../models/unified/integrations/ChannexBookingRevision.js";
import { ChannexSyncEvidence } from "../../models/unified/sync/ChannexSyncEvidence.js";
import { IntegrationSyncState } from "../../models/unified/sync/IntegrationSyncState.js";
import { IntegrationSyncLog } from "../../models/unified/sync/IntegrationSyncLog.js";
import { UnifiedThreadNote } from "../../models/unified/collaboration/UnifiedThreadNote.js";
import { UnifiedInboxChannelPreference } from "../../models/unified/messaging/UnifiedInboxChannelPreference.js";
import { MessageAutomation } from "../../models/automation/MessageAutomation.js";
import { MessageAutomationDelivery } from "../../models/automation/MessageAutomationDelivery.js";
import { BookingAutomationOutbox } from "../../models/automation/BookingAutomationOutbox.js";
import { ChannexAriOutbox } from "../../models/channelManagement/ChannexAriOutbox.js";
import { SiteMinderAriOutbox } from "../../models/channelManagement/SiteMinderAriOutbox.js";
import { HomeAutomationDevice } from "../../models/homeAutomation/HomeAutomationDevice.js";
import { AccessCredential } from "../../models/homeAutomation/AccessCredential.js";
import { CredentialLease } from "../../models/homeAutomation/CredentialLease.js";
import { HomeAutomationDeviceAudit } from "../../models/homeAutomation/HomeAutomationDeviceAudit.js";

import { PropertyTask } from "../../models/Property_Task.js";
import { Property_Task_Activity } from "../../models/Property_Task_Activity.js";
import { Property_Task_Checklist_Item } from "../../models/Property_Task_Checklist_Item.js";
import { Host_Settings } from "../../models/Host_Settings.js";
import { Task_Notification } from "../../models/Task_Notification.js";
import { Communication_Preferences } from "../../models/Communication_Preferences.js";
import { Host_Notification_Preferences } from "../../models/Host_Notification_Preferences.js";
import { Company_Profile } from "../../models/Company_Profile.js";
import { Kpi_Snapshot } from "../../models/Kpi_Snapshot.js";
import { PriceLabs_Connection } from "../../models/PriceLabs_Connection.js";
import { Team_Member } from "../../models/Team_Member.js";
import { Property_Owner } from "../../models/Property_Owner.js";
import { Property_Owner_Property } from "../../models/Property_Owner_Property.js";
import { Owner_Statement_Snapshot } from "../../models/Owner_Statement_Snapshot.js";
import { Document } from "../../models/Document.js";
import { Document_Version } from "../../models/Document_Version.js";
import { Document_Relationship } from "../../models/Document_Relationship.js";
import { Document_Activity } from "../../models/Document_Activity.js";
import { Property_Moderation_Event } from "../../models/Property_Moderation_Event.js";
import { Invoice } from "../../models/Invoice.js";

import { Review } from "../../models/Review.js";
import { Review_Rating } from "../../models/Review_Rating.js";
import { Review_Category } from "../../models/Review_Category.js";
import { Review_Request } from "../../models/Review_Request.js";
import { Review_Response } from "../../models/Review_Response.js";
import { Review_Flag } from "../../models/Review_Flag.js";
import { Review_Alert } from "../../models/Review_Alert.js";


export const Tables = [
  Amenities,
  Amenity_And_Category,
  Amenity_Categories,
  Availability_Restrictions,
  Booking,
  Faq,
  General_Details,
  Guest_Favorite,
  Standalone_Site_Draft,
  Standalone_Site_Event,
  Payment,
  Property,
  Property_Amenity,
  Property_Availability,
  Property_Availability_Restriction,
  Property_Check_In,
  Property_Draft,
  Property_General_Detail,
  Property_Image,
  Property_Image_Legacy,
  Property_Image_Variant,
  Property_Location,
  Property_Pricing,
  Property_Calendar_Override,
  Property_CustomRule,
  Property_Rule,
  Property_Technical_Details,
  Property_Test_Status,
  Property_Type,
  Property_Types,
  Rules,
  Stripe_Connected_Accounts,
  StripeAccountRecoveryAudit,

  UnifiedThread,
  UnifiedMessage,

  ChannelIntegrationAccount,
  ChannelIntegrationChannel,
  ChannelIntegrationProperty,
  ChannelIntegrationRatePlan,
  ChannelIntegrationRoomType,
  ChannelReservationLink,
  GuestRiskAssessment,
  ChannexBookingRevision,
  ChannexSyncEvidence,
  IntegrationSyncState,
  IntegrationSyncLog,
  UnifiedThreadNote,
  UnifiedInboxChannelPreference,
  MessageAutomation,
  MessageAutomationDelivery,
  BookingAutomationOutbox,
  ChannexAriOutbox,
  SiteMinderAriOutbox,
  HomeAutomationDevice,
  AccessCredential,
  CredentialLease,
  HomeAutomationDeviceAudit,

  User_Table,
  PropertyTask,
  Property_Task_Activity,
  Property_Task_Checklist_Item,
  Host_Settings,
  Task_Notification,
  Communication_Preferences,
  Host_Notification_Preferences,
  Company_Profile,
  Kpi_Snapshot,
  PriceLabs_Connection,
  Team_Member,
  Property_Owner,
  Property_Owner_Property,
  Owner_Statement_Snapshot,
  Document,
  Document_Version,
  Document_Relationship,
  Document_Activity,
  Property_Moderation_Event,
  Invoice,
  EnterpriseRatePlan,
  Review,
  Review_Rating,
  Review_Category,
  Review_Request,
  Review_Response,
  Review_Flag,
  Review_Alert,
  Review_Alert_Work,
  DirectBookingWebsiteRatePlan,
];
