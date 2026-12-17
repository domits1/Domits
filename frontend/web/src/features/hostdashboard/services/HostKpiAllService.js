import { getAccessToken } from "../../../../src/services/getAccessToken.js";

const BASE_URL = "https://3biydcr59g.execute-api.eu-north-1.amazonaws.com/default/";

const readKpiBody = async (response) => {
  if (!response.ok) {
    return undefined;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return undefined;
  }

  if (data?.body) {
    try {
      data = JSON.parse(data.body);
    } catch {
      return undefined;
    }
  }

  return data;
};

export const HostKpiAllService = {
  async fetchAll(hostId, filterType, startDate, endDate) {
    if (!hostId) throw new Error("Host ID is missing");
    const effectiveFilterType = filterType ?? "monthly";
    const token = getAccessToken();

    const formatDate = (isoDate) => {
      if (!isoDate) return "";
      const [y, m, d] = isoDate.split("-");
      return `${d}-${m}-${y}`;
    };

    let url = `${BASE_URL}?hostId=${hostId}&metric=all&filterType=${effectiveFilterType}`;

    if (effectiveFilterType === "custom" && startDate && endDate) {
      url += `&startDate=${formatDate(startDate)}&endDate=${formatDate(endDate)}`;
    }

    const response = await fetch(url, {
      headers: { Authorization: token },
    });

    const data = await readKpiBody(response);
    if (data === undefined) {
      return null;
    }

    return data?.all ?? data ?? {};
  },

  async fetchMonthlyTrend(year) {
    const response = await fetch(`${BASE_URL}?metric=monthlyTrend&year=${year}`, {
      headers: { Authorization: getAccessToken() },
    });

    const data = await readKpiBody(response);
    if (!Array.isArray(data?.months)) {
      return null;
    }

    return data;
  },
};
