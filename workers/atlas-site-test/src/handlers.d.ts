import type { ApiRequest } from '../../../shared/request';
import type { ApiResponse } from '../../../shared/http';

export type Handler = (req: ApiRequest, res: ApiResponse) => void | Promise<void>;
export declare const API_HANDLERS: Readonly<Record<string, Handler>>;
