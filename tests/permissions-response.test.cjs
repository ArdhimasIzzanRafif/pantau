const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")
const ts = require("typescript")

function loadTs(relativePath, dependencies = {}) {
  const filename = path.join(__dirname, "..", relativePath)
  const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require: (name) => name in dependencies ? dependencies[name] : require(name),
  }, { filename })
  return module.exports
}

async function responseFor(role, rolePermissions) {
  const permissions = loadTs("src/lib/permissions.ts")
  const route = loadTs("src/app/api/permissions/route.ts", {
    "@/lib/permissions": permissions,
    "@/lib/db": { prisma: { organization: { findUnique: async () => ({ rolePermissions }) } } },
    "@/lib/api-helpers": {
      requireAuth: async () => ({ role, organizationId: "organization" }),
      isResponse: (value) => value instanceof Response,
    },
  })
  const response = await route.GET()
  assert.equal(response.headers.get("Cache-Control"), "no-store")
  return response.json()
}

test("Supervisor receives its effective defaults when organization permissions are unset", async () => {
  const body = await responseFor("SUPERVISOR", null)
  assert.deepEqual(Object.keys(body), ["SUPERVISOR"])
  assert.equal(body.SUPERVISOR.TRANSFER, "EDIT")
  assert.equal(body.SUPERVISOR.STOCK_LOCATION, "VIEW")
  assert.equal(Object.keys(body.SUPERVISOR).length, 9)
})

test("explicitly disabled permissions remain disabled", async () => {
  assert.deepEqual(await responseFor("SUPERVISOR", { SUPERVISOR: {} }), { SUPERVISOR: {} })
})

test("custom permissions stay restricted to the current role and configured features", async () => {
  assert.deepEqual(await responseFor("SUPERVISOR", {
    SUPERVISOR: { TRANSFER: "VIEW" }, ADMIN_GUDANG: { OPNAME: "EDIT" },
  }), { SUPERVISOR: { TRANSFER: "VIEW" } })
})

test("Owner receives stored configuration so settings can distinguish unset defaults", async () => {
  assert.deepEqual(await responseFor("OWNER", null), {})
  assert.deepEqual(await responseFor("OWNER", { SUPERVISOR: {} }), { SUPERVISOR: {} })
})

test("Kasir and unknown roles receive no backoffice permissions", async () => {
  assert.deepEqual(await responseFor("KASIR", null), { KASIR: {} })
  assert.deepEqual(await responseFor("UNKNOWN", null), {})
})
