/// <reference path="./axios-shim.d.ts" />
import axios from "axios";

// ---- the body is returned; the callers read it ------------------------------------------------

// Expected fields: name, owner (read by the two callers below)
export async function getProject(id: string) {
  const res = await fetch(`/api/c1/${id}`);
  return res.json();
}

export async function showProject(id: string) {
  const project = await getProject(id);
  return project.name + project.owner;
}

export function showProjectThen(id: string) {
  return getProject(id).then((p: any) => p.name);
}

// Expected fields: title (the response is returned, the caller reads the body)
export function rawProject(id: string) {
  return fetch(`/api/c2/${id}`);
}

export async function useRaw() {
  const res = await rawProject("1");
  const data = await res.json();
  return data.title;
}

// Expected fields: [].name (axios: the response is returned)
export function loadBoards() {
  return axios.get("/api/c3");
}

export async function showBoards() {
  const { data } = await loadBoards();
  return data.map((b: any) => b.name);
}

// Expected fields: email (axios: the data is returned)
export async function loadUser() {
  const { data } = await axios.get("/api/c4");
  return data;
}

export async function showUser() {
  const user = await loadUser();
  return user.email;
}

// Expected fields: label (a then chain is returned)
export function loadTag() {
  return fetch("/api/c5").then((r) => r.json());
}

export async function showTag() {
  const tag = await loadTag();
  return tag.label;
}

// Expected fields: slug (a method, called through this)
export class Client {
  async getTeam() {
    const res = await fetch("/api/c6");
    return await res.json();
  }

  async describe() {
    const team = await this.getTeam();
    return team.slug;
  }
}

// Expected fields: none (two returns: the callers may read something else)
export async function maybe(flag: boolean) {
  const res = await fetch("/api/c7");
  if (flag) return res.json();
  return null;
}

export async function useMaybe() {
  const m = await maybe(true);
  return m.ignored;
}

// Expected fields: id (selected is assigned by the code itself, so it is not a field of the response)
export async function decorated() {
  const res = await fetch("/api/c8");
  const data = await res.json();
  data.selected = false;
  return data.selected || data.id;
}

// Expected fields: deep (returned twice: inner, then middle)
export async function inner() {
  const res = await fetch("/api/c9");
  return res.json();
}

export function middle() {
  return inner();
}

export async function outer() {
  const o = await middle();
  return o.deep;
}

// Expected fields: done (an arrow function in a const)
export const fetchTodo = async (id: string) => {
  const res = await fetch(`/api/c10/${id}`);
  return res.json();
};

export async function showTodo() {
  const t = await fetchTodo("1");
  return t.done;
}

// Expected fields: none (the url is a parameter: the call is dynamic)
async function request(url: string) {
  const res = await fetch(url);
  return res.json();
}

export async function useRequest() {
  const x = await request("/api/c11");
  return x.anything;
}

// Expected fields: none (a function that returns itself must not loop forever)
export async function recursive(n: number): Promise<any> {
  if (n > 0) return recursive(n - 1);
  const res = await fetch("/api/c12");
  return res.json();
}