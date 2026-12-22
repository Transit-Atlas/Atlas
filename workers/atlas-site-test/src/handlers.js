// CIV-6008: the site's functions, the files Vercel runs (api/*.ts). Plain JS so the Workers type check stops here: those
// files are type-checked with the app (tsconfig.json), whose browser and Vite types the Workers' check doesn't load.
import geo from '../../../api/geo';
import shareImage from '../../../api/share-image';
import sharePreview from '../../../api/share-preview';
import version from '../../../api/version';
import { apiPath } from '../../../shared/rules/paths';

export const API_HANDLERS = {
  [apiPath('geo')]: geo,
  // vercel.json's privacy-region rewrite names the file.
  [apiPath('geo.ts')]: geo,
  [apiPath('share-image')]: shareImage,
  [apiPath('share-preview')]: sharePreview,
  [apiPath('version')]: version,
};
