// SNCFT live and details proxy helpers (server only).

export const SNCFT_LIVE_URL = 'https://www.sncft.com.tn/wp-content/plugins/sncft-live-tracker/proxy.php';
export const SNCFT_DETAILS_URL = 'https://www.sncft.com.tn/wp-content/plugins/sncft-live-tracker/details.php';

/** Train ids are digits only. Anything else is rejected before it reaches the upstream URL. */
export function isValidTrainId(id: string | null): id is string {
  return typeof id === 'string' && /^\d+$/.test(id) && id.length <= 12;
}

export function detailsUrl(id: string): string {
  return `${SNCFT_DETAILS_URL}?id=${encodeURIComponent(id)}`;
}
