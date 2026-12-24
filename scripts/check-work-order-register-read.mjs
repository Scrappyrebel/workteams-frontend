import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadWorkOrderRegister, readWorkOrderRows } from "../lib/work-order-register-read.mjs";
import {
  countWorkOrdersByStatus, isWorkOrderOverdue, isWorkOrderDueToday,
  workOrderDaysOverdue, sortWorkOrders, validWorkOrderDate, workOrderPriceLabel,
} from "../lib/work-order-list.mjs";

const company = "company-fixture", member = "member-fixture";
const row = (id, extra = {}) => ({ id, company_id: company, ...extra });
const order = (id, extra = {}) => row(id, {
  assigned_to: member, status: "open", priority: "normal", due_date: "2026-12-21",
  created_at: "2026-12-22T12:00:00Z", ...extra,
});
function fakeClient(tables, transform = result => result, cap = 83) {
  const calls = [];
  return {
    calls,
    from(table) {
      const filters = [], sort = [];
      let exact = false;
      const query = {
        select(_columns, options) { exact = options?.count === "exact"; return this; },
        eq(key, value) { filters.push([key, value]); return this; },
        order(key, opts = {}) { sort.push([key, opts.ascending !== false]); return this; },
        async range(start, end) {
          calls.push({ table, filters: [...filters], sort: [...sort], exact, start, end });
          const all = (tables[table] || []).filter(item => filters.every(([key, val]) => item[key] === val))
            .sort((a,b) => {
              for (const [key, asc] of sort) {
                if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (asc ? 1 : -1);
              }
              return 0;
            });
          return transform({ data: all.slice(start, start + Math.min(cap, end - start + 1)), count: exact ? all.length : null }, { table, start });
        },
      };
      return query;
    },
  };
}

test("complete manager register across short pages, including supporting records", async () => {
  const orders = Array.from({length: 1203}, (_, i) => order("order-" + String(i).padStart(4,"0")));
  const locations = Array.from({length: 1001}, (_, i) => row("location-" + i, {name: "Site " + i}));
  const members = [row(member, {display_name: "Example assigned member"}), ...Array.from({length: 1002}, (_,i) => row("member-" + i, {display_name: "Member " + i}))];
  const sb = fakeClient({work_orders: orders, locations, team_directory: members});
  const result = await loadWorkOrderRegister(sb, company, member, true);
  assert.equal(result.orders.length, 1203);
  assert.equal(result.locations.length, 1001);
  assert.equal(result.members.length, 1003);
  assert.equal(result.orders[1202].assignee_name, "Example assigned member");
  assert.ok(sb.calls.every(c => c.exact && c.filters.some(([key,value]) => key === "company_id" && value === company)));
  assert.ok(sb.calls.filter(c => c.table === "work_orders").every(c => c.sort.at(-1)[0] === "id"));
  assert.equal(new Set(result.orders.map(o => o.id)).size, result.orders.length);
});

test("employee uses existing own-assignment list and own directory only", async () => {
  const sb = fakeClient({
    work_orders: [order("one"), order("two")],
    team_directory: [row(member, {display_name: "Example member"})],
  });
  const result = await loadWorkOrderRegister(sb, company, member, false);
  assert.deepEqual(result.orders.map(o => o.id), ["one","two"]);
  assert.ok(result.orders.every(o => o.assignee_name === "Example member"));
  assert.equal(result.locations.length, 0);
  assert.equal(result.members.length, 0);
  assert.deepEqual(sb.calls.map(c => [c.table, c.filters]), [
    ["work_orders", [["company_id",company],["assigned_to",member]]],
    ["team_directory", [["company_id",company],["id",member]]],
  ]);
});

test("exact empty result is a valid empty register; no employee directory read needed", async () => {
  const sb = fakeClient({work_orders: []});
  assert.deepEqual(await loadWorkOrderRegister(sb, company, member, false), {orders: [], locations: [], members: []});
  assert.equal(sb.calls.length, 1);
});

test("missing saved assignee name is explicitly unavailable, not unassigned", async () => {
  const sb = fakeClient({work_orders: [order("one"), order("two", {assigned_to:null})]});
  const result = await loadWorkOrderRegister(sb, company, member, true);
  assert.deepEqual(result.orders.map(o => o.assignee_name), ["Assigned team member (name unavailable)", "Unassigned"]);
});

const hundred = Array.from({length:100}, (_,i) => order("order-" + i));
for (const [name, transform] of [
  ["missing exact count", result => ({...result,count:null})],
  ["count changes during paging", (result, c) => c.start ? {...result,count:101} : result],
  ["page stops early", (result,c) => c.start ? {...result,data:[]} : result],
  ["unavailable second page", (result,c) => c.start ? {error:{message:"temporary unavailable"}} : result],
  ["duplicate recorded identity", (result,c) => c.start ? {...result,data:[order("order-0"), ...result.data.slice(1)]} : result],
]) {
  test(name + " is not reported as a complete register", async () => {
    const sb = fakeClient({work_orders:hundred},transform);
    await assert.rejects(loadWorkOrderRegister(sb,company,member,false));
  });
}

test("supporting-record failure holds full register rather than blank selectors", async () => {
  const sb = fakeClient({work_orders:[order("one")]}, (result,c) => c.table === "locations" ? {error:{message:"read unavailable"}} : result);
  await assert.rejects(loadWorkOrderRegister(sb,company,member,true));
});

test("count beyond supported complete-read bound is explicitly unavailable", async () => {
  await assert.rejects(readWorkOrderRows(() => ({range:async()=>({count:10001,data:[]})}), () => true));
});

test("invalid calendar values never show as overdue or due today", () => {
  for (const value of ["2026-02-30","2026-1-01","2026-13-01","2026-12-21junk","",null]) {
    assert.equal(validWorkOrderDate(value),false);
    assert.equal(isWorkOrderOverdue(order("one",{due_date:value}),"2026-12-24"),false);
    assert.equal(isWorkOrderDueToday(order("one",{due_date:value}),"2026-12-24"),false);
    assert.equal(workOrderDaysOverdue(order("one",{due_date:value}),"2026-12-24"),0);
  }
  assert.equal(validWorkOrderDate("2024-02-29"),true);
  assert.equal(validWorkOrderDate("2026-02-29"),false);
  assert.equal(workOrderDaysOverdue(order("one"),"2026-12-24"),3);
  assert.equal(isWorkOrderOverdue(order("one"),"not-a-date"),false);
  assert.equal(isWorkOrderDueToday(order("one"),"2026-12-21"),true);
});

test("invalid status does not double count all; due-date sort leaves invalid dates last", () => {
  const rows = [order("one",{status:"all",due_date:"2026-02-30"}),order("two",{due_date:"2026-12-21"}),order("three",{status:"completed",due_date:null})];
  assert.deepEqual(countWorkOrdersByStatus(rows), {open:1,in_progress:0,completed:1,cancelled:0,all:3});
  assert.deepEqual(sortWorkOrders(rows,"due_date").map(o=>o.id),["two","one","three"]);
});

test("billable price shows exact recorded cents or explicitly needs review", () => {
  assert.equal(workOrderPriceLabel(null),null);
  assert.equal(workOrderPriceLabel(0),"$0.00");
  assert.equal(workOrderPriceLabel("0.1"),"$0.10");
  assert.equal(workOrderPriceLabel("1234.56"),"$1234.56");
  for (const value of ["","4junk", "1.000", -1, Infinity, NaN, false, "90071992547409.92"]) {
    assert.equal(workOrderPriceLabel(value),"Price needs review");
  }
});

test("page uses one guarded complete read and preserves existing save gate and writes", () => {
  const page = readFileSync("app/app/[companyId]/work-orders/page.js","utf8");
  assert.ok(page.includes("loadWorkOrderRegister(supabase(), company.id, member.id, isManager)"));
  assert.ok(page.includes("if (current !== request.current) return;"));
  assert.ok(page.includes("if (current === request.current) setReadState") && page.includes("request.current++;"));
  assert.ok(page.includes('if (!requireClockedIn(clockedIn, "create a work order")) return;'));
  assert.equal(page.split(".insert(").length-1,1);
  assert.equal(page.split("fetch(").length-1,1);
  assert.ok(page.includes("workOrderPriceLabel(o.agreed_price)"));
  assert.ok(page.includes("Overdue status needs review"));
  assert.ok(page.includes("Complete work orders or supporting records could not be verified."));
});
