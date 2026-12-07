import { site } from "./site";

const castlePin = "50.0907262,14.3996523";
const castleLegacyLink = "https://maps.app.goo.gl/W3UdjsUfZNNMmhKF7";

export function meetingMap(address: string, savedLink = "", savedEmbed = "") {
  const link = URL.canParse(savedLink) ? new URL(savedLink) : undefined;
  const params = link?.searchParams;
  const target = params?.get("destination") || params?.get("query") || params?.get("q");
  const isCastle = /^terzo cortile del castello di praga\b/i.test(address);
  const useAddress = !savedLink || target === address || savedLink === castleLegacyLink;
  const destination = useAddress && address === site.address
    ? "Rytířská & Železná, Praha 1"
    : useAddress && isCastle
      ? castlePin
      : target || address;

  return {
    mapUrl: savedLink && !target && savedLink !== castleLegacyLink
      ? savedLink
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=walking`,
    mapEmbedUrl: savedLink && !target && !isCastle && savedEmbed
      ? savedEmbed
      : `https://www.google.com/maps?q=${encodeURIComponent(destination)}&output=embed`,
  };
}
