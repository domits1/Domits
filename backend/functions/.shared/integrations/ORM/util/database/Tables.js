import { UnifiedThread } from "database/models/unified/messaging/UnifiedThread";
import { UnifiedMessage } from "database/models/unified/messaging/UnifiedMessage";
import { UnifiedInboxChannelPreference } from "database/models/unified/messaging/UnifiedInboxChannelPreference";
import { UnifiedMessageTemplate } from "database/models/unified/messaging/UnifiedMessageTemplate";
import { Booking } from "database/models/Booking";
import { Communication_Preferences } from "database/models/Communication_Preferences";
import { Host_Notification_Preferences } from "database/models/Host_Notification_Preferences";
import { Property } from "database/models/Property";
import { Property_Check_In } from "database/models/Property_Check_In";
import { Property_Location } from "database/models/Property_Location";
import { MessageAutomation } from "database/models/automation/MessageAutomation";
import { MessageAutomationDelivery } from "database/models/automation/MessageAutomationDelivery";
import { BookingAutomationOutbox } from "database/models/automation/BookingAutomationOutbox";

import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";
import { ChannelIntegrationProperty } from "database/models/unified/integrations/ChannelIntegrationProperty";
import { ChannelIntegrationRatePlan } from "database/models/unified/integrations/ChannelIntegrationRatePlan";
import { ChannelIntegrationRoomType } from "database/models/unified/integrations/ChannelIntegrationRoomType";
import { ChannelReservationLink } from "database/models/unified/integrations/ChannelReservationLink";
import { ChannexBookingRevision } from "database/models/unified/integrations/ChannexBookingRevision";
import { ChannelIntegrationChannel } from "database/models/unified/integrations/ChannelIntegrationChannel";

import { IntegrationSyncState } from "database/models/unified/sync/IntegrationSyncState";
import { IntegrationSyncLog } from "database/models/unified/sync/IntegrationSyncLog";
import { ChannexSyncEvidence } from "database/models/unified/sync/ChannexSyncEvidence";
import { ChannexAriOutbox } from "database/models/channelManagement/ChannexAriOutbox";
import { SiteMinderAriOutbox } from "database/models/channelManagement/SiteMinderAriOutbox";
import { HomeAutomationDeviceAudit } from "database/models/homeAutomation/HomeAutomationDeviceAudit";

export const Tables = [

  UnifiedThread,
  UnifiedMessage,
  UnifiedInboxChannelPreference,
  UnifiedMessageTemplate,
  Communication_Preferences,
  Host_Notification_Preferences,
  Booking,
  Property,
  Property_Check_In,
  Property_Location,
  MessageAutomation,
  MessageAutomationDelivery,
  BookingAutomationOutbox,

  ChannelIntegrationAccount,
  ChannelIntegrationProperty,
  ChannelIntegrationRatePlan,
  ChannelIntegrationRoomType,
  ChannelReservationLink,
  ChannexBookingRevision,
  ChannelIntegrationChannel,

  IntegrationSyncState,
  IntegrationSyncLog,
  ChannexSyncEvidence,
  ChannexAriOutbox,
  SiteMinderAriOutbox,
  HomeAutomationDeviceAudit,
];
