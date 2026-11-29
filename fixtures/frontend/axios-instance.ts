/// <reference path="./axios-shim.d.ts" />
import axios from "axios";

export const api = axios.create({ baseURL: "/api/v4" });