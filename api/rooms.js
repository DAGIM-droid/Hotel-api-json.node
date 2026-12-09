const db = require("./db");
const { sendJson, getBody, requireAdmin } = require("./helpers");

async function roomTypeExists(roomTypeId) {
  const [rows] = await db.query("SELECT room_type_id FROM room_types WHERE room_type_id = ?", [roomTypeId]);
  return rows.length > 0;
}

async function listRooms(req, res, query) {
  let where = "WHERE 1=1";
  const params = [];

  if (query.room_type) {
    where += " AND type_name = ?";
    params.push(query.room_type);
  }

  // Availability search: only offered when both dates are given. A room qualifies
  // when it isn't under long-term maintenance AND it has no "booked" or "checked_in"
  // reservation whose date range overlaps the requested one.
  //
  // Two date ranges overlap when: existing.check_in < requested.check_out
  //                            AND existing.check_out > requested.check_in
  if (query.check_in && query.check_out) {
    where += ` AND rooms.status = 'available'
               AND NOT EXISTS (
                 SELECT 1 FROM reservations
                 WHERE reservations.room_id = rooms.room_id
                   AND reservations.status IN ('booked', 'checked_in')
                   AND reservations.check_in < ?
                   AND reservations.check_out > ?
               )`;
    params.push(query.check_out, query.check_in);
  }

  let page = parseInt(query.page, 10) || 1;
  let limit = parseInt(query.limit, 10) || 10;
  if (page < 1) page = 1;
  if (limit < 1) limit = 10;
  const offset = (page - 1) * limit;

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM rooms JOIN room_types ON rooms.room_type_id = room_types.room_type_id ${where}`,
    params
  );
  const total = countRows[0].total;

  const sql = `SELECT rooms.*, room_types.type_name, room_types.price_per_night FROM rooms
               JOIN room_types ON rooms.room_type_id = room_types.room_type_id
               ${where}
               ORDER BY rooms.room_number ASC
               LIMIT ${limit} OFFSET ${offset}`;
  const [rows] = await db.query(sql, params);

  sendJson(res, 200, { data: rows, page, limit, total });
}

async function getRoom(req, res, id) {
  const [rows] = await db.query(
    `SELECT rooms.*, room_types.type_name, room_types.price_per_night, room_types.description FROM rooms
     JOIN room_types ON rooms.room_type_id = room_types.room_type_id
     WHERE rooms.room_id = ?`,
    [id]
  );
  if (!rows[0]) {
    return sendJson(res, 404, { error: "Room not found" });
  }
  sendJson(res, 200, rows[0]);
}

async function createRoom(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.room_number || !data.room_type_id) {
    return sendJson(res, 400, { error: "room_number and room_type_id are required" });
  }
  if (!(await roomTypeExists(data.room_type_id))) {
    return sendJson(res, 400, { error: "room_type_id does not reference an existing room type" });
  }

  const [existing] = await db.query("SELECT room_id FROM rooms WHERE room_number = ?", [data.room_number]);
  if (existing.length > 0) {
    return sendJson(res, 409, { error: "That room number already exists" });
  }

  const [result] = await db.query(
    "INSERT INTO rooms (room_number, room_type_id, status) VALUES (?, ?, 'available')",
    [data.room_number, data.room_type_id]
  );
  sendJson(res, 201, { id: result.insertId, message: "Room created" });
}

async function updateRoom(req, res, id) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.room_number || !data.room_type_id || !data.status) {
    return sendJson(res, 400, { error: "room_number, room_type_id, and status are required" });
  }
  if (!["available", "maintenance"].includes(data.status)) {
    return sendJson(res, 400, { error: "status must be 'available' or 'maintenance'" });
  }
  if (!(await roomTypeExists(data.room_type_id))) {
    return sendJson(res, 400, { error: "room_type_id does not reference an existing room type" });
  }

  await db.query(
    "UPDATE rooms SET room_number = ?, room_type_id = ?, status = ? WHERE room_id = ?",
    [data.room_number, data.room_type_id, data.status, id]
  );
  sendJson(res, 200, { message: "Room updated" });
}

// ---- Dispatcher ----
async function handleRooms(req, res, query) {
  const method = req.method;
  const id = query.id;

  if (method === "GET" && id) {
    await getRoom(req, res, id);
  } else if (method === "GET") {
    await listRooms(req, res, query);
  } else if (method === "POST") {
    await createRoom(req, res);
  } else if (method === "PUT" && id) {
    await updateRoom(req, res, id);
  } else if (method === "PUT") {
    sendJson(res, 400, { error: "id parameter is required, e.g. ?id=1" });
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleRooms, roomTypeExists };
