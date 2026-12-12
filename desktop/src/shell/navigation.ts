import { APP_HOST, APP_SCHEME } from './appProtocol';

export const isAppUrl = (url: string): boolean => {
  try {
    // `URL.origin` is the string "null" for custom schemes, so compare the parts.
    const parsed = new URL(url);
    return parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST;
  } catch {
    return false;
  }
};

/** Only plain https links ever leave the app, and only through the system browser. */
export const isExternalHttps = (url: string): boolean => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};
