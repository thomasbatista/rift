/// <reference path="./axios-shim.d.ts" />
import axios from "axios";

// Expected fields: name
export async function destructured() {
  const { data } = await axios.get("/api/a1");
  return data.name;
}

// Expected fields: id, title (res.data, and an alias of it)
export async function viaResponse() {
  const res = await axios.get("/api/a2");
  const body = res.data;
  return res.data.id + body.title;
}

// Expected fields: label (then with res.data)
export function thenData() {
  return axios.get("/api/a3").then((res: any) => res.data.label);
}

// Expected fields: size (then with a destructured data)
export function thenDestructured() {
  return axios.get("/api/a4").then(({ data }: any) => data.size);
}

// Expected fields: [].name (data renamed, then used as a list)
export async function renamed() {
  const { data: projects } = await axios.get("/api/a5");
  return projects.map((p: any) => p.name);
}

// Expected fields: kind (data read inline)
export async function inline() {
  return (await axios.post("/api/a6", {})).data.kind;
}

// Expected fields: mode (through a then that returns data)
export async function throughThen() {
  const data = await axios.get("/api/a7").then((res: any) => res.data);
  return data.mode;
}

// Expected fields: none (the response itself is handed on)
export async function escapes(use: (value: unknown) => void) {
  use(await axios.get("/api/a8"));
}