/// <reference path="./axios-shim.d.ts" />
import axios from "axios";
import { api as sharedApi } from "./axios-instance";

const api = axios.create({ baseURL: "/api/v2" });
const trailing = axios.create({ baseURL: "/api/v3/" });
const unknownBase = axios.create({ baseURL: readBaseUrl() });

// Expected: GET /api/plain, literal, confidence 1
export const plain = () => axios.get("/api/plain");

// Expected: POST /api/items, literal, confidence 1
export const create = (body: unknown) => axios.post("/api/items", body);

// Expected: PUT /api/items/{id}, template, confidence 0.8
export const update = (id: string, body: unknown) => axios.put(`/api/items/${id}`, body);

// Expected: DELETE /api/items/1, literal, confidence 1
export const remove = () => axios.delete("/api/items/1");

// Expected: GET /api/v2/boards, template, confidence 0.9 (instance with a baseURL)
export const listBoards = () => api.get("/boards");

// Expected: GET /api/v3/things, template, confidence 0.9 (slashes joined once)
export const things = () => trailing.get("things");

// Expected: GET /api/v4/shared, template, confidence 0.9 (instance created in another file)
export const shared = () => sharedApi.get("/shared");

// Expected: POST /api/cfg, literal, confidence 1 (config object)
export const viaConfig = () => axios({ url: "/api/cfg", method: "post" });

// Expected: DELETE /api/v2/req, template, confidence 0.9 (request() on an instance)
export const viaRequest = () => api.request({ url: "/req", method: "delete" });

// Expected: GET /api/v9/own, template, confidence 0.9 (a per-request baseURL replaces the instance one)
export const ownBase = () => api.get("/own", { baseURL: "/api/v9" });

// Expected: UNKNOWN, url null, dynamic, confidence 0 (the method is a variable)
export const unknownMethod = (verb: string) => axios({ url: "/api/dyn", method: verb });

// Expected: GET, url null, dynamic, confidence 0 (the baseURL is not known)
export const noBase = () => unknownBase.get("/x");

// Expected: GET, url null, dynamic, confidence 0 (the url comes from a parameter)
export const fromParameter = (url: string) => axios.get(url);

// Expected: GET, url null, dynamic, confidence 0 (an absolute url is another server)
export const absolute = () => axios.get("https://other.example.com/x");

// Expected: GET, url null, dynamic, confidence 0 (an absolute url ignores the baseURL, and is another server)
export const absoluteWithBase = () => api.get("https://other.example.com/y");

// Not calls to axios: nothing is expected from the next three lines.
const cache = new Map<string, string>();
export const notAxios1 = () => cache.get("key");
export const notAxios2 = () => new URLSearchParams("a=1").delete("a");
export const notAxios3 = (headers: Headers) => headers.get("content-type");

// Only so editors know the function exists; the extractor does not need it.
declare function readBaseUrl(): string;