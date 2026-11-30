// Expected fields: name, owner
export async function plain(id: string) {
  const res = await fetch(`/api/f1/${id}`);
  const data = await res.json();
  return `${data.name} ${data.owner}`;
}

// Expected fields: name, owner (destructured, one of them renamed)
export async function destructured() {
  const res = await fetch("/api/f2");
  const { name, owner: who } = await res.json();
  return name + who;
}

// Expected fields: owner (the body is read inline)
export async function inline() {
  return (await (await fetch("/api/f3")).json()).owner;
}

// Expected fields: title
export function thenChain() {
  return fetch("/api/f4").then((r) => r.json()).then((d) => d.title);
}

// Expected fields: id, label (destructured in the callback)
export function thenDestructured() {
  return fetch("/api/f5").then((r) => r.json()).then(({ id, label }) => `${id}${label}`);
}

// Expected fields: status (await on a then chain)
export async function awaitThen() {
  const body = await fetch("/api/f6").then((r) => r.json());
  return body.status;
}

// Expected fields: [].active, [].id, [].label, [].name, [].title (the body is a list)
export async function list() {
  const res = await fetch("/api/f7");
  const items = await res.json();
  items.map((i: any) => i.name);
  for (const it of items) console.log(it.id);
  console.log(items[0].title, items.length);
  return items.filter((i: any) => i.active).map((i: any) => i.label);
}

// Expected fields: id (assigning, deleting and incrementing are writes, not reads)
export async function writes() {
  const res = await fetch("/api/f8");
  const data = await res.json();
  data.extra = 1;
  delete data.old;
  data.count++;
  return data.id;
}

// Expected fields: none (the body is handed to another function)
export async function escapes(setState: (value: unknown) => void) {
  const res = await fetch("/api/f9");
  setState(await res.json());
}

// Expected fields: foo, owner (optional chaining and casts)
export async function casts() {
  const res = await fetch("/api/f10");
  const data = await res.json();
  return (data as { owner: { name: string } })?.owner?.name + (data as any).foo;
}

// Expected fields: alias (a const alias is followed)
export async function alias() {
  const res = await fetch("/api/f11");
  const data = await res.json();
  const copy = data;
  return copy.alias;
}

// Expected fields: none (a let may be reassigned, so it is not followed)
export async function reassigned(other: any) {
  const res = await fetch("/api/f12");
  let data = await res.json();
  data = other;
  return data.x;
}

// Expected fields: none (text, not json)
export async function text() {
  const res = await fetch("/api/f13");
  return (await res.text()).length;
}

// Expected fields: weird-key (a string key)
export async function stringKey() {
  const res = await fetch("/api/f14");
  const data = await res.json();
  return data["weird-key"];
}

// Expected fields: none (members every object has are not fields)
export async function builtins() {
  const res = await fetch("/api/f15");
  const data = await res.json();
  return data.toString() + data.hasOwnProperty("x");
}