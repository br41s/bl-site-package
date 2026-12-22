import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { discontinuedProductHandler, emptyListingHandler } from "./discontinued-products.js";

const CATEGORIES = new Map([
  ["123-bolsa", "Plastificadoras"],
  ["124-sin-categoria", ""],
  ["125-otra", "Otra"],
]);
const BUILT = new Set(["plastificadoras"]);

const servers = [];
after(() => servers.forEach((s) => s.close()));

// The relevant slice of src/server.js: the handler, then the catch-all.
async function serve() {
  const app = express();
  app.use(
    discontinuedProductHandler({
      findCategory: (slug) => CATEGORIES.get(slug),
      categoryBuilt: (slug) => BUILT.has(slug),
    }),
  );
  app.use((req, res) => res.status(404).end());
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);
  return (path, init) =>
    fetch(`http://127.0.0.1:${server.address().port}${path}`, { redirect: "manual", ...init });
}

async function expectRedirect(get, path, target) {
  const res = await get(path);
  assert.equal(res.status, 302, path);
  assert.equal(res.headers.get("location"), target, path);
}

// The raw category names a client's catalogue carries.
const CATEGORY_NAMES = ["Papelería", "Agendas escolares"];

// The relevant slice of src/server.js for the empty listings: the handler,
// then the catch-all. `calls` records every findCategoryNames invocation.
async function serveEmptyListings() {
  const calls = [];
  const app = express();
  app.use(
    emptyListingHandler({
      findCategoryNames: () => {
        calls.push("categories");
        return CATEGORY_NAMES;
      },
    }),
  );
  app.use((req, res) => res.status(404).end());
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);
  const get = (path, init) =>
    fetch(`http://127.0.0.1:${server.address().port}${path}`, { redirect: "manual", ...init });
  return { get, calls };
}

describe("discontinued product pages", () => {
  test("a product that is no longer built goes to its category page", async () => {
    const get = await serve();
    await expectRedirect(get, "/productos/123-bolsa", "/productos/categoria/plastificadoras/");
    await expectRedirect(get, "/productos/123-bolsa.html", "/productos/categoria/plastificadoras/");
  });

  test("an unbuilt category falls back to the shop", async () => {
    const get = await serve();
    await expectRedirect(get, "/productos/125-otra", "/productos/");
  });

  test("a product with no category goes to the shop", async () => {
    const get = await serve();
    await expectRedirect(get, "/productos/124-sin-categoria", "/productos/");
  });

  test("an unknown product stays a 404", async () => {
    const get = await serve();
    assert.equal((await get("/productos/999-nada")).status, 404);
  });

  test("non-product paths and non-GET requests are left alone", async () => {
    const get = await serve();
    const paths = [
      "/productos/",
      "/productos/2",
      "/productos/categoria/plastificadoras/",
      "/productos/marca/x/",
      "/servicios",
    ];
    for (const path of paths) assert.equal((await get(path)).status, 404, path);
    assert.equal((await get("/productos/123-bolsa", { method: "POST" })).status, 404);
  });

  test("the query string is dropped", async () => {
    const get = await serve();
    await expectRedirect(get, "/productos/123-bolsa?utm=1", "/productos/categoria/plastificadoras/");
  });
});

describe("empty brand and category pages", () => {
  test("an unbuilt brand page goes to the shop whatever the brand, in every URL shape", async () => {
    const { get, calls } = await serveEmptyListings();
    const paths = [
      "/productos/marca/sprintjet",
      "/productos/marca/sprintjet/",
      "/productos/marca/sprintjet/index.html",
      "/productos/marca/art-design/",
    ];
    for (const path of paths) await expectRedirect(get, path, "/productos/");
    assert.deepEqual(calls, []);
  });

  test("a category whose name has accents goes to the shop", async () => {
    const { get } = await serveEmptyListings();
    await expectRedirect(get, "/productos/categoria/papeleria/", "/productos/");
    await expectRedirect(get, "/productos/categoria/agendas-escolares/", "/productos/");
  });

  test("an unknown category stays a 404", async () => {
    const { get } = await serveEmptyListings();
    assert.equal((await get("/productos/categoria/desconocida/")).status, 404);
  });

  test("non-GET requests are left alone", async () => {
    const { get, calls } = await serveEmptyListings();
    assert.equal((await get("/productos/marca/sprintjet/", { method: "POST" })).status, 404);
    assert.deepEqual(calls, []);
  });

  test("the category names are read once until the cache expires", async () => {
    let clock = 0;
    let reads = 0;
    const handler = emptyListingHandler({ findCategoryNames: () => (reads++, ["Papelería"]), now: () => clock });
    const hit = () =>
      handler({ method: "GET", path: "/productos/categoria/nada/" }, {}, () => {});
    hit();
    hit();
    assert.equal(reads, 1);
    clock = 60_000;
    hit();
    assert.equal(reads, 2);
  });

  test("a numbered shop page past the end of the catalogue goes to the shop", async () => {
    const { get, calls } = await serveEmptyListings();
    for (const path of ["/productos/343", "/productos/343/", "/productos/343/index.html"]) {
      await expectRedirect(get, path, "/productos/");
    }
    assert.deepEqual(calls, []);
  });

  test("paths that are not a brand or category page never ask for the names", async () => {
    const { get, calls } = await serveEmptyListings();
    for (const path of ["/productos/", "/productos/123-algo", "/servicios"]) {
      assert.equal((await get(path)).status, 404, path);
    }
    assert.deepEqual(calls, []);
  });
});
