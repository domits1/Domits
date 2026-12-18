import React, { useContext, useEffect, useMemo, useState } from "react";
import { UserProvider } from "./hostmessages/context/AuthContext";
import { useAuth } from "./hostmessages/hooks/useAuth";
import { LanguageContext } from "../../context/LanguageContext";
import WhatsAppConnection from "./hostintegrations/components/WhatsAppConnection";
import { WHATSAPP_CONNECTION_ID } from "./hostintegrations/components/IntegrationCard";
import IntegrationMarketplace from "./hostintegrations/components/IntegrationMarketplace";
import {
  INTEGRATION_CATALOG,
  withDistributionAccess,
  withSiteMinderSetup,
} from "./hostintegrations/utils/integrationCatalog";
import { isSiteMinderEnabled } from "./hostintegrations/siteminder/siteMinderApi";
import { loadChannexAccess } from "./channexadmin/channexCertificationAccess";
import { resolveIntegrationContent } from "./hostintegrations/utils/integrationContent";
import "./hostintegrations/HostIntegrations.scss";

function HostIntegrationsInner() {
  const { userId } = useAuth();
  const { language } = useContext(LanguageContext);
  const texts = resolveIntegrationContent(language);
  const [hasDistributionAccess, setHasDistributionAccess] = useState(false);

  // The same check as the menu entry and the Distribution route guard. Until it answers, the host gets the Sales cards.
  useEffect(() => {
    let mounted = true;
    loadChannexAccess()
      .then(
        (allowed) => allowed === true,
        () => false
      )
      .then((granted) => {
        if (mounted) setHasDistributionAccess(granted);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const integrations = useMemo(
    () => withSiteMinderSetup(withDistributionAccess(INTEGRATION_CATALOG, hasDistributionAccess), isSiteMinderEnabled()),
    [hasDistributionAccess]
  );

  return (
    <main className="host-integrations-page">
      <header className="host-integrations-hero">
        <div>
          <p className="host-integrations-eyebrow">Host dashboard</p>
          <h1>{texts.title}</h1>
          <p className="host-integrations-subtitle">{texts.subtitle}</p>
        </div>
      </header>

      <IntegrationMarketplace integrations={integrations} texts={texts} />

      <section id={WHATSAPP_CONNECTION_ID} className="host-integrations-connection">
        <WhatsAppConnection userId={userId} />
      </section>
    </main>
  );
}

export default function HostIntegrations() {
  return (
    <UserProvider>
      <HostIntegrationsInner />
    </UserProvider>
  );
}
