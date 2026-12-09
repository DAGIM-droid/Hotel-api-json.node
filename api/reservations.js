const db = require("./db");
const { sendJson, getBody, requireAuth, requireAdmin } = require("./helpers");

// GET reservations — a guest sees only their own; an admin sees every reservation.
async function listReservations(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  let sql = `SELECT reservations.*, rooms.room_number, users.username AS guest_username
             FROM reservations
             JOIN rooms ON reservations.room_id = rooms.room_id
             JOIN users ON reservations.guest_id = users.user_id`;
  const params = [];

  if (user.role !== "admin") {
    sql += " WHERE reservations.guest_id = ?";
    params.push(user.user_id);
  }
  sql += " ORDER BY reservations.check_in DESC";

  const [rows] = await db.query(sql, params);
  sendJson(res, 200, rows);
}

// GET reservations?id=1 — a guest may only view their own; an admin may view any.
async function getReservation(req, res, id) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query(
    `SELECT reservations.*, rooms.room_number, users.username AS guest_username
     FROM reservations
     JOIN rooms ON reservations.room_id = rooms.room_id
     JOIN users ON reservations.guest_id = users.user_id
     WHERE reservations.reservation_id = ?`,
    [id]
  );
  const reservation = rows[0];
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }
  if (user.role !== "admin" && reservation.guest_id !== user.user_id) {
    return sendJson(res, 403, { error: "You can only view your own reservations" });
  }
  sendJson(res, 200, reservation);
}

// POST reservations — body: { room_id, check_in, check_out }
async function createReservation(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const data = await getBody(req);
  if (!data || !data.room_id || !data.check_in || !data.check_out) {
    return sendJson(res, 400, { error: "room_id, check_in, and check_out are required" });
  }
  if (new Date(data.check_out) <= new Date(data.check_in)) {
    return sendJson(res, 400, { error: "check_out must be after check_in" });
  }

  const [roomRows] = await db.query(
    `SELECT rooms.room_id, rooms.status, room_types.price_per_night FROM rooms
     JOIN room_types ON rooms.room_type_id = room_types.room_type_id
     WHERE rooms.room_id = ?`,
    [data.room_id]
  );
  const room = roomRows[0];
  if (!room) {
    return sendJson(res, 404, { error: "Room not found" });
  }
  if (room.status !== "available") {
    return sendJson(res, 400, { error: "This room is under maintenance and can't be reserved" });
  }

  // Same overlap check as the rooms availability search — see rooms.js for the explanation.
  const [overlapping] = await db.query(
    `SELECT reservation_id FROM reservations
     WHERE room_id = ? AND status IN ('booked', 'checked_in')
       AND check_in < ? AND check_out > ?`,
    [data.room_id, data.check_out, data.check_in]
  );
  if (overlapping.length > 0) {
    return sendJson(res, 409, { error: "This room is already reserved for part of that date range" });
  }

  const nights = Math.round((new Date(data.check_out) - new Date(data.check_in)) / (1000 * 60 * 60 * 24));
  const totalAmount = (nights * Number(room.price_per_night)).toFixed(2);

  const [result] = await db.query(
    `INSERT INTO reservations (room_id, guest_id, check_in, check_out, status, total_amount)
     VALUES (?, ?, ?, ?, 'booked', ?)`,
    [data.room_id, user.user_id, data.check_in, data.check_out, totalAmount]
  );

  sendJson(res, 201, { id: result.insertId, total_amount: Number(totalAmount), message: "Reservation created" });
}

// PUT reservations?id=1&action=cancel — guest cancels their own, only while still "booked"
async function cancelReservation(req, res, id) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query("SELECT reservation_id, guest_id, status FROM reservations WHERE reservation_id = ?", [id]);
  const reservation = rows[0];
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }
  if (user.role !== "admin" && reservation.guest_id !== user.user_id) {
    return sendJson(res, 403, { error: "You can only cancel your own reservations" });
  }
  if (reservation.status !== "booked") {
    return sendJson(res, 400, { error: "Only a reservation that is still 'booked' can be cancelled" });
  }

  await db.query("UPDATE reservations SET status = 'cancelled' WHERE reservation_id = ?", [id]);
  sendJson(res, 200, { message: "Reservation cancelled" });
}

// PUT reservations?id=1&action=check-in — admin only
async function checkIn(req, res, id) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [rows] = await db.query("SELECT reservation_id, status FROM reservations WHERE reservation_id = ?", [id]);
  const reservation = rows[0];
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }
  if (reservation.status !== "booked") {
    return sendJson(res, 400, { error: "Only a 'booked' reservation can be checked in" });
  }

  await db.query("UPDATE reservations SET status = 'checked_in' WHERE reservation_id = ?", [id]);
  sendJson(res, 200, { message: "Guest checked in" });
}

// PUT reservations?id=1&action=check-out — admin only
async function checkOut(req, res, id) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [rows] = await db.query("SELECT reservation_id, status FROM reservations WHERE reservation_id = ?", [id]);
  const reservation = rows[0];
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }
  if (reservation.status !== "checked_in") {
    return sendJson(res, 400, { error: "Only a 'checked_in' reservation can be checked out" });
  }

  await db.query("UPDATE reservations SET status = 'checked_out' WHERE reservation_id = ?", [id]);
  sendJson(res, 200, { message: "Guest checked out" });
}

// ---- Dispatcher ----
async function handleReservations(req, res, query) {
  const method = req.method;
  const id = query.id;
  const action = query.action;

  if (method === "GET" && id) {
    await getReservation(req, res, id);
  } else if (method === "GET") {
    await listReservations(req, res);
  } else if (method === "POST") {
    await createReservation(req, res);
  } else if (method === "PUT" && id && action === "cancel") {
    await cancelReservation(req, res, id);
  } else if (method === "PUT" && id && action === "check-in") {
    await checkIn(req, res, id);
  } else if (method === "PUT" && id && action === "check-out") {
    await checkOut(req, res, id);
  } else {
    sendJson(res, 400, { error: "Invalid request" });
  }
}

module.exports = { handleReservations };
