import { useEffect, useState } from "react";
import { loadChannexAccess } from "../../channexadmin/channexCertificationAccess";

export const DISTRIBUTION_LINK = "/hostdashboard/distribution";

// The Distribution page is behind the Channex access check, the same one as its menu entry and its route guard.
// A host without that access would end on "Distribution isn't available for this account", so they keep the
// destination the step had before. Until the check answers, and when it fails, the host gets that destination too.
export const useChannelsStepLink = (fallbackLink) => {
  const [hasDistributionAccess, setHasDistributionAccess] = useState(false);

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

  return hasDistributionAccess ? DISTRIBUTION_LINK : fallbackLink;
};
