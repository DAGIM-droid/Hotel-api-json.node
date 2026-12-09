// Smoke test for the Hotel Reservation API.
//
// Checks every endpoint and the main business rules against a RUNNING server
// (start it first with `npm start`, in another terminal). It creates its own test
// accounts and data, so run it against a freshly imported database; to reset
// afterwards, re-import database.sql and run `npm run seed-admin` again.
//
//   npm run smoke-test

const BASE = process.env.API_BASE || "http://localhost:3000/api";
const ADMIN = { username: "admin", password: "Admin@12345" };
const run = Date.now().toString(36); // keeps test usernames unique between runs

let passed = 0;
let failed = 0;
const samples = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

function check(label, condition, detail) {
  if (condition) {
    passed++;
    console.log("  PASS  " + label);
  } else {
    failed++;
    console.log("  FAIL  " + label + (detail ? "  ->  " + detail : ""));
  }
}

function expectStatus(label, res, status) {
  check(label, res.status === status, "expected " + status + ", got " + res.status + " " + JSON.stringify(res.data));
}

// Remembers a real response so the documentation can show genuine sample output.
function sample(name, res) {
  samples[name] = { status: res.status, body: res.data };
}

function login(username, password) {
  return call("POST", "/auth?action=login", { body: { username, password } });
}

// Registers a fresh account and logs it in; returns { token, user, username }.
async function newAccount(prefix) {
  const username = prefix + "_" + run;
  const reg = await call("POST", "/auth?action=register", {
    body: { username, email: username + "@test.com", password: "password123" },
  });
  expectStatus("register " + username, reg, 201);
  const res = await login(username, "password123");
  return { token: res.data.token, user: res.data.user, username };
}

// ---- Checks shared by every project: accounts, admin user management, password, logout ----

async function checkAuthBasics(expectedRole) {
  const acct = await newAccount("viewer");
  expectStatus("duplicate username rejected", await call("POST", "/auth?action=register", { body: { username: acct.username, email: "dup" + run + "@test.com", password: "password123" } }), 409);
  expectStatus("duplicate email rejected", await call("POST", "/auth?action=register", { body: { username: "other" + run, email: acct.username + "@test.com", password: "password123" } }), 409);
  expectStatus("short password rejected", await call("POST", "/auth?action=register", { body: { username: "s" + run, email: "s" + run + "@t.com", password: "short" } }), 400);
  expectStatus("bad email rejected", await call("POST", "/auth?action=register", { body: { username: "b" + run, email: "nope", password: "password123" } }), 400);
  expectStatus("missing fields rejected", await call("POST", "/auth?action=register", { body: { username: "m" + run } }), 400);
  expectStatus("wrong password is 401", await login(acct.username, "wrongpass"), 401);
  const lg = await login(acct.username, "password123");
  sample("login", lg);
  check("login returns a token and the user's role (" + expectedRole + ")", lg.status === 200 && typeof lg.data.token === "string" && lg.data.user.role === expectedRole, JSON.stringify(lg.data));
  const prof = await call("GET", "/auth?action=profile", { token: acct.token });
  expectStatus("profile with token", prof, 200);
  sample("profile", prof);
  expectStatus("profile without token is 401", await call("GET", "/auth?action=profile"), 401);
  expectStatus("a made-up token is 401", await call("GET", "/auth?action=profile", { token: "not-a-real-token" }), 401);
  return acct;
}

// users list/detail/suspend/activate — and the admin account staying out of reach
async function checkAdminUsers(adminToken, adminId, acct) {
  const users = await call("GET", "/users", { token: adminToken });
  expectStatus("GET /users", users, 200);
  sample("users_list", users);
  check("admin account is not in the user list", Array.isArray(users.data) && users.data.every((u) => u.role !== "admin"));
  check("list contains the test account", users.data.some((u) => u.username === acct.username));
  expectStatus("non-admin cannot list users (403)", await call("GET", "/users", { token: acct.token }), 403);
  expectStatus("no token cannot list users (401)", await call("GET", "/users"), 401);
  expectStatus("GET /users?id=", await call("GET", "/users?id=" + acct.user.id, { token: adminToken }), 200);
  expectStatus("viewing the admin through /users is 404", await call("GET", "/users?id=" + adminId, { token: adminToken }), 404);
  expectStatus("suspending the admin is 404", await call("PUT", "/users?id=" + adminId + "&action=suspend", { token: adminToken }), 404);
  expectStatus("suspend user", await call("PUT", "/users?id=" + acct.user.id + "&action=suspend", { token: adminToken }), 200);
  expectStatus("suspended user cannot log in (403)", await login(acct.username, "password123"), 403);
  expectStatus("suspended user's existing token is rejected (403)", await call("GET", "/auth?action=profile", { token: acct.token }), 403);
  expectStatus("activate user", await call("PUT", "/users?id=" + acct.user.id + "&action=activate", { token: adminToken }), 200);
  const back = await login(acct.username, "password123");
  expectStatus("activated user can log in again", back, 200);
  acct.token = back.data.token;
  expectStatus("suspending a missing user is 404", await call("PUT", "/users?id=999999&action=suspend", { token: adminToken }), 404);
}

async function checkPasswordAndLogout() {
  const fresh = await newAccount("pw");
  expectStatus("wrong current password is 401", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "nope", new_password: "newpassword1" } }), 401);
  expectStatus("short new password is 400", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "password123", new_password: "short" } }), 400);
  expectStatus("change password", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "password123", new_password: "newpassword1" } }), 200);
  expectStatus("login with the new password", await login(fresh.username, "newpassword1"), 200);
  expectStatus("the old password no longer works", await login(fresh.username, "password123"), 401);
  expectStatus("logout", await call("POST", "/auth?action=logout", { token: fresh.token }), 200);
  expectStatus("the token is dead after logout (401)", await call("GET", "/auth?action=profile", { token: fresh.token }), 401);
}

async function adminLoginToken() {
  const res = await login(ADMIN.username, ADMIN.password);
  expectStatus("admin login", res, 200);
  return { token: res.data.token, id: res.data.user.id };
}

async function main() {
  console.log("Hotel Reservation API smoke test\n");
  const admin = await adminLoginToken();
  const at = admin.token;

  console.log("Public endpoints");
  const types = await call("GET", "/room-types");
  expectStatus("GET /room-types", types, 200);
  check("room types have numeric price_per_night", types.data.length > 0 && typeof types.data[0].price_per_night === "number");
  sample("room_types", types);
  const rooms = await call("GET", "/rooms");
  expectStatus("GET /rooms", rooms, 200);
  check("rooms list has data/page/limit/total", Array.isArray(rooms.data.data) && rooms.data.total > 0 && rooms.data.limit === 10);
  sample("rooms_list", rooms);
  const room1 = await call("GET", "/rooms?id=" + rooms.data.data[0].room_id);
  expectStatus("GET /rooms?id=", room1, 200);
  sample("room_detail", room1);
  expectStatus("missing room is 404", await call("GET", "/rooms?id=999999"), 404);
  const std = await call("GET", "/rooms?room_type=" + encodeURIComponent(types.data[0].type_name));
  check("room_type filter works", std.status === 200 && std.data.data.every((r) => r.type_name === types.data[0].type_name));
  const avail = await call("GET", "/rooms?check_in=2030-01-10&check_out=2030-01-12");
  expectStatus("availability search", avail, 200);
  check("rooms under maintenance are excluded from availability", avail.data.data.every((r) => r.status === "available"));
  check("without dates, maintenance rooms are still listed", rooms.data.data.some((r) => r.status === "maintenance"));

  console.log("\nAccounts");
  const g1 = await checkAuthBasics("guest");
  const g2 = await newAccount("guest2");

  console.log("\nAdmin: room types and rooms");
  expectStatus("guest cannot add a room type (403)", await call("POST", "/room-types", { token: g1.token, body: { type_name: "X", price_per_night: 10 } }), 403);
  expectStatus("room type without a price is 400", await call("POST", "/room-types", { token: at, body: { type_name: "NoPrice" + run } }), 400);
  const rt = await call("POST", "/room-types", { token: at, body: { type_name: "Smoke Type " + run, price_per_night: 100, description: "Test" } });
  expectStatus("POST /room-types", rt, 201);
  expectStatus("duplicate room type is 409", await call("POST", "/room-types", { token: at, body: { type_name: "Smoke Type " + run, price_per_night: 100 } }), 409);
  const rn = "S" + run.slice(-5);
  expectStatus("guest cannot add a room (403)", await call("POST", "/rooms", { token: g1.token, body: { room_number: rn, room_type_id: rt.data.id } }), 403);
  expectStatus("bad room_type_id is 400", await call("POST", "/rooms", { token: at, body: { room_number: rn, room_type_id: 99999 } }), 400);
  const room = await call("POST", "/rooms", { token: at, body: { room_number: rn, room_type_id: rt.data.id } });
  expectStatus("POST /rooms", room, 201);
  expectStatus("duplicate room number is 409", await call("POST", "/rooms", { token: at, body: { room_number: rn, room_type_id: rt.data.id } }), 409);
  const rid = room.data.id;
  const rn2 = "T" + run.slice(-5);
  const room2 = await call("POST", "/rooms", { token: at, body: { room_number: rn2, room_type_id: rt.data.id } });
  expectStatus("a second test room", room2, 201);
  expectStatus("invalid status is 400", await call("PUT", "/rooms?id=" + room2.data.id, { token: at, body: { room_number: rn2, room_type_id: rt.data.id, status: "broken" } }), 400);
  expectStatus("mark room 2 as maintenance", await call("PUT", "/rooms?id=" + room2.data.id, { token: at, body: { room_number: rn2, room_type_id: rt.data.id, status: "maintenance" } }), 200);

  console.log("\nReservations (test room costs 100 per night)");
  const body = (room_id, check_in, check_out) => ({ room_id, check_in, check_out });
  expectStatus("reserving without login is 401", await call("POST", "/reservations", { body: body(rid, "2030-03-01", "2030-03-05") }), 401);
  expectStatus("missing fields is 400", await call("POST", "/reservations", { token: g1.token, body: { room_id: rid } }), 400);
  expectStatus("check_out before check_in is 400", await call("POST", "/reservations", { token: g1.token, body: body(rid, "2030-03-05", "2030-03-01") }), 400);
  expectStatus("unknown room is 404", await call("POST", "/reservations", { token: g1.token, body: body(999999, "2030-03-01", "2030-03-05") }), 404);
  expectStatus("a room under maintenance can't be reserved (400)", await call("POST", "/reservations", { token: g1.token, body: body(room2.data.id, "2030-03-01", "2030-03-05") }), 400);
  const r1 = await call("POST", "/reservations", { token: g1.token, body: body(rid, "2030-03-01", "2030-03-05") });
  expectStatus("guest 1 reserves 4 nights", r1, 201);
  sample("reservation_create", r1);
  check("total_amount is the NUMBER 400", r1.data.total_amount === 400, "got " + JSON.stringify(r1.data.total_amount));
  expectStatus("overlapping dates are rejected (409)", await call("POST", "/reservations", { token: g2.token, body: body(rid, "2030-03-03", "2030-03-07") }), 409);
  const r2 = await call("POST", "/reservations", { token: g2.token, body: body(rid, "2030-03-05", "2030-03-08") });
  expectStatus("checking in the day another guest checks out is allowed", r2, 201);
  check("3 nights costs 300", r2.data.total_amount === 300, JSON.stringify(r2.data));
  const r3 = await call("POST", "/reservations", { token: g2.token, body: body(rid, "2026-02-26".replace("2026", "2030"), "2030-03-01") });
  expectStatus("checking out the day another guest checks in is allowed", r3, 201);

  const searchBusy = await call("GET", "/rooms?room_type=" + encodeURIComponent("Smoke Type " + run) + "&check_in=2030-03-02&check_out=2030-03-03");
  check("availability search excludes the booked room", searchBusy.status === 200 && !searchBusy.data.data.some((r) => r.room_id === rid));
  const searchFree = await call("GET", "/rooms?room_type=" + encodeURIComponent("Smoke Type " + run) + "&check_in=2030-04-01&check_out=2030-04-03");
  check("availability search includes it for free dates", searchFree.status === 200 && searchFree.data.data.some((r) => r.room_id === rid));

  const mine = await call("GET", "/reservations", { token: g1.token });
  expectStatus("GET /reservations as guest", mine, 200);
  sample("reservations_list", mine);
  check("guest sees only their own", mine.data.length === 1 && mine.data[0].reservation_id === r1.data.id);
  check("dates are plain strings and total_amount is a number", mine.data[0].check_in === "2030-03-01" && typeof mine.data[0].total_amount === "number", JSON.stringify(mine.data[0]));
  check("includes room_number and status booked", mine.data[0].room_number === rn && mine.data[0].status === "booked");
  const one = await call("GET", "/reservations?id=" + r1.data.id, { token: g1.token });
  expectStatus("owner views a reservation", one, 200);
  sample("reservation_detail", one);
  expectStatus("another guest cannot view it (403)", await call("GET", "/reservations?id=" + r1.data.id, { token: g2.token }), 403);
  expectStatus("a missing reservation is 404", await call("GET", "/reservations?id=999999", { token: g1.token }), 404);
  const all = await call("GET", "/reservations", { token: at });
  check("admin sees every reservation", all.status === 200 && all.data.length >= 3);

  expectStatus("another guest cannot cancel it (403)", await call("PUT", "/reservations?id=" + r2.data.id + "&action=cancel", { token: g1.token }), 403);
  expectStatus("owner cancels (booked)", await call("PUT", "/reservations?id=" + r2.data.id + "&action=cancel", { token: g2.token }), 200);
  expectStatus("cancelling twice is 400", await call("PUT", "/reservations?id=" + r2.data.id + "&action=cancel", { token: g2.token }), 400);
  expectStatus("a cancelled reservation stops blocking the dates", await call("POST", "/reservations", { token: g1.token, body: body(rid, "2030-03-05", "2030-03-08") }), 201);

  console.log("\nCheck-in, check-out, payments");
  expectStatus("guest cannot check in (403)", await call("PUT", "/reservations?id=" + r1.data.id + "&action=check-in", { token: g1.token }), 403);
  expectStatus("check-out before check-in is 400", await call("PUT", "/reservations?id=" + r3.data.id + "&action=check-out", { token: at }), 400);
  expectStatus("admin checks in", await call("PUT", "/reservations?id=" + r1.data.id + "&action=check-in", { token: at }), 200);
  expectStatus("checking in twice is 400", await call("PUT", "/reservations?id=" + r1.data.id + "&action=check-in", { token: at }), 400);
  expectStatus("a checked-in reservation can't be cancelled (400)", await call("PUT", "/reservations?id=" + r1.data.id + "&action=cancel", { token: g1.token }), 400);

  const p0 = await call("GET", "/payments?reservation_id=" + r1.data.id, { token: g1.token });
  check("no payments yet", p0.status === 200 && Array.isArray(p0.data) && p0.data.length === 0);
  expectStatus("payments need reservation_id (400)", await call("GET", "/payments", { token: g1.token }), 400);
  expectStatus("guest cannot record a payment (403)", await call("POST", "/payments?reservation_id=" + r1.data.id, { token: g1.token, body: { amount: 100, payment_method: "cash" } }), 403);
  expectStatus("negative amount is 400", await call("POST", "/payments?reservation_id=" + r1.data.id, { token: at, body: { amount: -5, payment_method: "cash" } }), 400);
  expectStatus("unknown payment method is 400", await call("POST", "/payments?reservation_id=" + r1.data.id, { token: at, body: { amount: 100, payment_method: "bitcoin" } }), 400);
  expectStatus("payment for a missing reservation is 404", await call("POST", "/payments?reservation_id=999999", { token: at, body: { amount: 100, payment_method: "cash" } }), 404);
  const pay = await call("POST", "/payments?reservation_id=" + r1.data.id, { token: at, body: { amount: 250.5, payment_method: "card" } });
  expectStatus("admin records a payment", pay, 201);
  sample("payment_create", pay);
  const p1 = await call("GET", "/payments?reservation_id=" + r1.data.id, { token: g1.token });
  expectStatus("guest views the payments on their reservation", p1, 200);
  sample("payments_list", p1);
  check("payment amount is the number 250.5 and payment_date is a string", p1.data.length === 1 && p1.data[0].amount === 250.5 && typeof p1.data[0].payment_date === "string", JSON.stringify(p1.data));
  expectStatus("another guest cannot view them (403)", await call("GET", "/payments?reservation_id=" + r1.data.id, { token: g2.token }), 403);
  expectStatus("admin checks out", await call("PUT", "/reservations?id=" + r1.data.id + "&action=check-out", { token: at }), 200);
  expectStatus("checking out twice is 400", await call("PUT", "/reservations?id=" + r1.data.id + "&action=check-out", { token: at }), 400);

  console.log("\nAdmin: users and statistics");
  await checkAdminUsers(at, admin.id, g1);
  const stats = await call("GET", "/statistics", { token: at });
  expectStatus("GET /statistics", stats, 200);
  sample("statistics", stats);
  check("statistics counts are numbers and revenue includes the 250.5 payment", ["total_guests", "total_rooms", "total_reservations", "total_revenue"].every((k) => typeof stats.data[k] === "number") && stats.data.total_revenue >= 250.5, JSON.stringify(stats.data));
  expectStatus("guest cannot read statistics (403)", await call("GET", "/statistics", { token: g1.token }), 403);

  console.log("\nPassword change and logout");
  await checkPasswordAndLogout();
}

main()
  .then(() => {
    console.log("\n" + passed + " passed, " + failed + " failed");
    if (process.env.SAVE_SAMPLES) require("fs").writeFileSync(process.env.SAVE_SAMPLES, JSON.stringify(samples, null, 2));
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error("Test run crashed:", err.message);
    process.exit(1);
  });
