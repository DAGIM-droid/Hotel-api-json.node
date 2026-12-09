const db = require("./db");
const { sendJson, getBody, requireAuth, requireAdmin } = require("./helpers");

const VALID_METHODS = ["cash", "card", "mobile_money"];

async function getReservationOr404(reservationId) {
  const [rows] = await db.query("SELECT reservation_id, guest_id FROM reservations WHERE reservation_id = ?", [reservationId]);
  return rows[0] || null;
}

// GET payments?reservation_id=1 — the reservation's owner, or an admin
async function listPayments(req, res, reservationId) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const reservation = await getReservationOr404(reservationId);
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }
  if (user.role !== "admin" && reservation.guest_id !== user.user_id) {
    return sendJson(res, 403, { error: "You can only view payments for your own reservations" });
  }

  const [rows] = await db.query(
    "SELECT payment_id, reservation_id, amount, payment_date, payment_method FROM payments WHERE reservation_id = ? ORDER BY payment_date ASC",
    [reservationId]
  );
  sendJson(res, 200, rows);
}

// POST payments?reservation_id=1 — admin only
async function createPayment(req, res, reservationId) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const reservation = await getReservationOr404(reservationId);
  if (!reservation) {
    return sendJson(res, 404, { error: "Reservation not found" });
  }

  const data = await getBody(req);
  if (!data || data.amount === undefined || !data.payment_method) {
    return sendJson(res, 400, { error: "amount and payment_method are required" });
  }
  if (!(Number(data.amount) > 0)) {
    return sendJson(res, 400, { error: "amount must be a positive number" });
  }
  if (!VALID_METHODS.includes(data.payment_method)) {
    return sendJson(res, 400, { error: "payment_method must be one of: " + VALID_METHODS.join(", ") });
  }

  const [result] = await db.query(
    "INSERT INTO payments (reservation_id, amount, payment_method) VALUES (?, ?, ?)",
    [reservationId, data.amount, data.payment_method]
  );
  sendJson(res, 201, { id: result.insertId, message: "Payment recorded" });
}

// ---- Dispatcher ----
async function handlePayments(req, res, query) {
  if (!query.reservation_id) {
    return sendJson(res, 400, { error: "reservation_id parameter is required, e.g. ?reservation_id=1" });
  }
  if (req.method === "GET") {
    await listPayments(req, res, query.reservation_id);
  } else if (req.method === "POST") {
    await createPayment(req, res, query.reservation_id);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handlePayments };
