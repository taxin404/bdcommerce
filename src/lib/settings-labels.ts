import { t, type Locale } from './i18n';

/**
 * Field labels for the settings validation errors. Keep this server-side and
 * inject the result as JSON so the client bundle does not need every
 * translation.
 */
const SETTINGS_MESSAGE_KEYS: Record<string, string> = {
  'Expected a site-relative path or an http(s) URL': 'admin.errors.invalid_url',
  'An enabled wallet needs a number': 'admin.errors.wallet_number_required',
  'Expected a 6-digit hex colour': 'admin.errors.invalid_color',
  'Expected a CSS length such as 0.75rem': 'admin.errors.invalid_length',
  'Zone ids must be unique': 'admin.errors.unique_zones',
  'The fallback zone must be one of the zones': 'admin.errors.fallback_zone',
  'Every district must map to an existing zone': 'admin.errors.district_zone',
  'Use an https image address without a trailing slash': 'admin.errors.image_address',
  'Use a public https URL without a trailing slash': 'admin.errors.gateway_url',
  'UddoktaPay needs the panel API URL': 'admin.errors.gateway_api_url',
  'Expected a Google OAuth client ID': 'admin.errors.google_client_id',
  'Expected an email address': 'admin.errors.email_from',
  'Expected a numeric Meta Pixel ID': 'admin.errors.pixel_id',
  'Primary must have 4.5:1 contrast with white button text': 'admin.errors.primary_contrast',
};

/** Localized field problems; the client bundle only gets the strings in use. */
export function buildSettingsMessages(locale: Locale): Record<string, string> {
  const messages: Record<string, string> = {
    __fallback: t(locale, 'admin.errors.invalid_field'),
  };
  for (const [message, key] of Object.entries(SETTINGS_MESSAGE_KEYS)) {
    messages[message] = t(locale, key);
  }
  return messages;
}

export function buildSettingsLabels(locale: Locale): Record<string, string> {
  const label = (key: string) => t(locale, key);

  return {
    'name.en': label('admin.settings.nameEn'),
    'name.bn': label('admin.settings.nameBn'),
    'tagline.en': label('admin.settings.taglineEn'),
    'tagline.bn': label('admin.settings.taglineBn'),
    logo: label('admin.settings.logoLabel'),
    theme: label('admin.settings.theme'),
    'theme.primary': label('admin.settings.themePrimary'),
    'shipping.zone': label('admin.settings.zone'),
    'shipping.zoneId': label('admin.settings.zoneId'),
    'shipping.zoneLabelEn': label('admin.settings.zoneLabelEn'),
    'shipping.zoneLabelBn': label('admin.settings.zoneLabelBn'),
    'shipping.zoneFee': label('admin.settings.zoneFee'),
    'shipping.fallbackZone': label('admin.settings.fallbackZone'),
    'shipping.freeShippingOver': label('admin.settings.freeShippingOver'),
    'shipping.districtZone': label('admin.settings.districtZones'),
    payments: label('admin.settings.payments'),
    'payments.cod': label('admin.settings.cod'),
    'payments.bkash': label('admin.settings.bkash'),
    'payments.nagad': label('admin.settings.nagad'),
    'payments.uddoktapay': label('admin.settings.uddoktapay'),
    'payments.uddoktapay.api_url': label('admin.settings.uddoktapayUrl'),
    'payments.uddoktapay.enabled': label('admin.settings.enabledLabel'),
    accounts: label('admin.settings.accounts'),
    'accounts.enabled': label('admin.settings.accountsEnabled'),
    'accounts.google_client_id': label('admin.settings.googleClientId'),
    'accounts.magic_link_enabled': label('admin.settings.magicLinkEnabled'),
    'accounts.email_from': label('admin.settings.accountEmailFrom'),
    'payments.enabled': label('admin.settings.enabledLabel'),
    'payments.number': label('admin.settings.walletNumber'),
    'payments.type': label('admin.settings.walletType'),
    'payments.qr': label('admin.settings.walletQr'),
    'images.address': label('admin.settings.imageAddress'),
    'inventory.lowStockThreshold': label('admin.settings.lowStockThreshold'),
    'contact.phone': label('admin.settings.phone'),
    'contact.email': label('admin.settings.email'),
    'contact.address.en': label('admin.settings.addressEn'),
    'contact.address.bn': label('admin.settings.addressBn'),
    'social.facebook': label('admin.settings.facebook'),
    'social.messenger': label('admin.settings.messenger'),
    'social.whatsapp': label('admin.settings.whatsapp'),
    'social.instagram': label('admin.settings.instagram'),
    home_sections: label('admin.settings.sections'),
    'fraud.enabled': label('admin.settings.fraudEnabled'),
    'fraud.orderLimitPerPhone24h': label('admin.settings.fraudPhoneLimit'),
    'fraud.orderLimitPerIp24h': label('admin.settings.fraudIpLimit'),
    'fraud.advancePaymentForFlaggedPhones': label('admin.settings.fraudAdvance'),
    'tracking.fbPixelId': label('admin.settings.trackingPixelId'),
    'tracking.capi': label('admin.settings.trackingCapi'),
    'pages.about.en': label('admin.settings.pageAboutEn'),
    'pages.about.bn': label('admin.settings.pageAboutBn'),
    'pages.delivery.en': label('admin.settings.pageDeliveryEn'),
    'pages.delivery.bn': label('admin.settings.pageDeliveryBn'),
    'pages.returns.en': label('admin.settings.pageReturnsEn'),
    'pages.returns.bn': label('admin.settings.pageReturnsBn'),
  };
}