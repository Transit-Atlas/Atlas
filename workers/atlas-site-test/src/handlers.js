// CIV-6008: the site's functions, the files Vercel runs (api/*.ts). Plain JS so the Workers type check stops here: those
// files are type-checked with the app (tsconfig.json), whose browser and Vite types the Workers' check doesn't load.
import geo from '../../../api/geo';
import shareImage from '../../../api/share-image';
import sharePreview from '../../../api/share-preview';
import version from '../../../api/version';

export const API_HANDLERS = {
  '/api/geo': geo,
  '/api/geo.ts': geo,
  '/api/share-image': shareImage,
  '/api/share-preview': sharePreview,
  '/api/version': version,
};
