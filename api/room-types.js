const db = require("./db");
const { sendJson, getBody, requireAdmin } = require("./helpers");

async function listRoomTypes(req, res) {
  const [rows] = await db.query(
    "SELECT room_type_id, type_name, price_per_night, description FROM room_types ORDER BY type_name ASC"
  );
  sendJson(res, 200, rows);
}

async function createRoomType(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.type_name || !data.price_per_night) {
    return sendJson(res, 400, { error: "type_name and price_per_night are required" });
  }

  const [existing] = await db.query("SELECT room_type_id FROM room_types WHERE type_name = ?", [data.type_name]);
  if (existing.length > 0) {
    return sendJson(res, 409, { error: "That room type already exists" });
  }

  const [result] = await db.query(
    "INSERT INTO room_types (type_name, price_per_night, description) VALUES (?, ?, ?)",
    [data.type_name, data.price_per_night, data.description || null]
  );
  sendJson(res, 201, { id: result.insertId, message: "Room type created" });
}

// ---- Dispatcher ----
async function handleRoomTypes(req, res) {
  if (req.method === "GET") {
    await listRoomTypes(req, res);
  } else if (req.method === "POST") {
    await createRoomType(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleRoomTypes };
