/*
 * Mavinci LIVE (zakładka w menu) łączy się z komputerem realizacji w sieci lokalnej przez ws://IP:8790.
 * - iOS: opis zgody „Sieć lokalna” (NSLocalNetworkUsageDescription); NSAllowsLocalNetworking już pozwala na ws:// w LAN.
 * - Android: połączenia bez TLS (ws://) w wersji release wymagają android:usesCleartextTraffic.
 */
const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

const LOCAL_NETWORK_TEXT = 'Mavinci CRM łączy się z komputerem Mavinci LIVE w tej samej sieci Wi‑Fi, aby sterować realizacją wizji, kamerami i światłem.';

module.exports = function withMavinciLocalNetwork(config) {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.NSLocalNetworkUsageDescription = mod.modResults.NSLocalNetworkUsageDescription || LOCAL_NETWORK_TEXT;
    const ats = mod.modResults.NSAppTransportSecurity || {};
    mod.modResults.NSAppTransportSecurity = { ...ats, NSAllowsLocalNetworking: true };
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (application) application.$['android:usesCleartextTraffic'] = 'true';
    return mod;
  });
  return config;
};
