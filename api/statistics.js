const db = require("./db");
const { sendJson, requireAdmin } = require("./helpers");

async function getStatistics(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [[{ total: totalGuests }]] = await db.query("SELECT COUNT(*) AS total FROM users WHERE role = 'guest'");
  const [[{ total: totalRooms }]] = await db.query("SELECT COUNT(*) AS total FROM rooms");
  const [[{ total: totalReservations }]] = await db.query("SELECT COUNT(*) AS total FROM reservations");
  const [[{ revenue }]] = await db.query("SELECT COALESCE(SUM(amount), 0) AS revenue FROM payments");

  sendJson(res, 200, {
    total_guests: totalGuests,
    total_rooms: totalRooms,
    total_reservations: totalReservations,
    total_revenue: Number(revenue),
  });
}

// ---- Dispatcher ----
async function handleStatistics(req, res) {
  if (req.method === "GET") {
    await getStatistics(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleStatistics };
